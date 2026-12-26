"""台語語音轉文字：把 Breeze-ASR-26 架在 Modal 上，給 CareLink 用。

部署：modal deploy asr-service/modal_app.py（不想打指令，用 docs/notebooks/deploy_modal.ipynb）

- 用 Modal 的 Server，不用 Web Function：Web Function 會把收到的內容（錄音）留最多 7 天，Server 不留。
- 沒帶鑰匙（Proxy Token）的人會被 Modal 擋在門外，也不會把主機叫醒。
- 不寫下任何錄音內容和聽到的字：Modal 會保留 log。
- 沒人用時主機會關掉，不計費。下一次要等它醒來，這段時間 Modal 會回 503，CareLink 會自己再問。
"""
import subprocess
import threading

import modal

MODEL = 'MediaTek-Research/Breeze-ASR-26'
REVISION = '7b992682e7f5ceedd0a41ebec240f01ba469d19e'  # 固定版本，重新部署時不會悄悄換掉
MODEL_DIR = '/model'
RATE = 16_000
MAX_BYTES = 8 * 1024 * 1024   # 和 CareLink 的上限一樣
MAX_SECONDS = 185             # CareLink 收 3 分鐘以內的語音
WINDOW = 28                   # 模型一次最多聽 30 秒
SILENT = 0.002                # 比這更小聲就是沒有人說話


def bake_model():
    """部署時跑一次：下載模型，存成一半大小的格式，之後開機比較快。"""
    import torch
    from transformers import WhisperForConditionalGeneration, WhisperProcessor
    WhisperProcessor.from_pretrained(MODEL, revision=REVISION).save_pretrained(MODEL_DIR)
    WhisperForConditionalGeneration.from_pretrained(MODEL, revision=REVISION, dtype=torch.float16).save_pretrained(MODEL_DIR)


def read_sound(data: bytes):
    """任何格式的錄音（LINE 的 m4a、瀏覽器的 webm）→ 16 kHz 單聲道。讀不出來就回 None。"""
    import numpy as np
    import tempfile
    with tempfile.NamedTemporaryFile() as f:  # m4a 的目錄可能在檔尾，ffmpeg 要能往回找
        f.write(data)
        f.flush()
        try:
            out = subprocess.run(
                ['ffmpeg', '-v', 'quiet', '-nostdin', '-protocol_whitelist', 'file', '-i', f.name, '-vn', '-t', str(MAX_SECONDS),
                 '-ac', '1', '-ar', str(RATE), '-f', 'f32le', 'pipe:1'],
                capture_output=True, timeout=30)
        except subprocess.TimeoutExpired:
            return None
    return np.frombuffer(out.stdout, dtype=np.float32) if out.returncode == 0 and out.stdout else None


def loudness(wave):
    """每 50 毫秒的音量。"""
    import numpy as np
    step = RATE // 20
    frames = wave[:len(wave) // step * step].reshape(-1, step)
    return np.sqrt((frames ** 2).mean(axis=1))


def pieces(wave):
    """長錄音切成一段一段，切在最安靜的地方，才不會把一個字切成兩半。"""
    while len(wave) > WINDOW * RATE:
        search = WINDOW - 8
        cut = search * RATE + int(loudness(wave[search * RATE:WINDOW * RATE]).argmin()) * (RATE // 20) + RATE // 40
        yield wave[:cut]
        wave = wave[cut:]
    if len(wave) >= RATE // 5:
        yield wave


class Ears:
    def __init__(self, folder=MODEL_DIR, device='cuda'):
        import torch
        from transformers import WhisperForConditionalGeneration, WhisperProcessor
        self.device = device
        self.dtype = torch.float16 if device == 'cuda' else torch.float32
        self.processor = WhisperProcessor.from_pretrained(folder)
        self.model = WhisperForConditionalGeneration.from_pretrained(folder, dtype=self.dtype).to(device).eval()
        self.lock = threading.Lock()

    def hear(self, wave) -> str:
        with self.lock:  # 一次聽一段，顯示卡記憶體才夠
            return ' '.join(t for t in (self._hear(p) for p in pieces(wave)) if t)

    def _hear(self, wave) -> str:
        import torch
        if loudness(wave).max() < SILENT:
            return ''  # 沒有人說話時模型會自己編字
        x = self.processor(wave, sampling_rate=RATE, return_tensors='pt', return_attention_mask=True)
        with torch.inference_mode():
            ids = self.model.generate(
                x.input_features.to(self.device, self.dtype), attention_mask=x.attention_mask.to(self.device),
                language='zh', task='transcribe', do_sample=False, num_beams=1, max_new_tokens=300)
        return self.processor.batch_decode(ids, skip_special_tokens=True)[0].strip()


def build_api(hear):
    from fastapi import FastAPI, File, HTTPException, UploadFile
    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @api.get('/health')
    def health():
        return {'ok': True}

    # 和 OpenAI 的語音轉文字同一種格式
    @api.post('/v1/audio/transcriptions')
    def transcribe(file: UploadFile = File(...)):
        data = file.file.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise HTTPException(413, 'too large')
        wave = read_sound(data)
        if wave is None:
            raise HTTPException(400, 'not a recording')
        return {'text': hear(wave)}

    return api


image = (
    modal.Image.debian_slim(python_version='3.13')
    .apt_install('ffmpeg')
    .pip_install('torch==2.14.1', 'transformers==5.24.1', 'accelerate==1.16.0', 'numpy==2.4.6',
                 'fastapi==0.168.5', 'uvicorn==0.58.0', 'python-multipart==0.0.37')
    .run_function(bake_model, memory=16384, timeout=3600)
)
app = modal.App('carelink-taigi', image=image)


@app.server(
    gpu='T4', cpu=2, memory=8192,
    max_containers=1,       # 最多開一台，花費不會失控
    scaledown_window=120,   # 說完 2 分鐘沒有下一句就關機
    startup_timeout=600, exit_grace_period=60,
)
class Breeze:
    @modal.enter()
    def start(self):
        import uvicorn
        ears = Ears()  # 先把模型準備好再開門
        threading.Thread(target=uvicorn.run, args=(build_api(ears.hear),),
                         kwargs={'host': '0.0.0.0', 'port': 8000, 'access_log': False}, daemon=True).start()
