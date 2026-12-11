import sharp = require('sharp');
import { ContractRedactor, Region, mosaic, toPixels } from './contract-redactor';

/** A white page with fine black-and-white stripes (like small writing) across it. */
async function page(width: number, height: number) {
  const raw = Buffer.alloc(width * height * 3, 255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if ((x >> 1) % 2 === 0 && (y >> 2) % 2 === 0) raw.fill(0, (y * width + x) * 3, (y * width + x) * 3 + 3);
  return sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).withExif({ IFD0: { Make: 'PhonePhone', Model: 'X' } }).toBuffer();
}
/** How much the pixels vary inside a box: writing varies a lot, a mosaic block hardly at all. */
async function spread(img: Buffer, box: { left: number; top: number; width: number; height: number }) {
  const part = await sharp(img).extract(box).greyscale().png().toBuffer();
  const { channels } = await sharp(part).stats();
  return channels[0].stdev;
}

describe('contract photo mosaic', () => {
  it('pads a box and keeps it inside the picture', () => {
    expect(toPixels({ kind: 'phone', x0: 100, y0: 100, x1: 300, y1: 150 }, 1000, 1000)).toEqual({ left: 70, top: 70, width: 260, height: 110 });
    expect(toPixels({ kind: 'x', x0: 990, y0: 990, x1: 1000, y1: 1000 }, 1000, 1000)).toMatchObject({ left: 960, top: 978 });
    // corners given the wrong way round still work
    expect(toPixels({ kind: 'x', x0: 300, y0: 150, x1: 100, y1: 100 }, 1000, 1000)).toEqual({ left: 70, top: 70, width: 260, height: 110 });
  });

  it('makes the writing in each box unreadable, leaves the rest, and drops the phone details', async () => {
    const img = await page(900, 600);
    expect((await sharp(img).metadata()).exif).toBeTruthy();
    const r: Region = { kind: 'id', x0: 200, y0: 300, x1: 500, y1: 400 };
    const out = await mosaic(img, [r]);
    const inside = { left: 200, top: 190, width: 250, height: 50 };
    const outside = { left: 650, top: 450, width: 200, height: 100 };
    expect(await spread(img, inside)).toBeGreaterThan(60);
    expect(await spread(out, inside)).toBeLessThan(15);
    expect(Math.abs((await spread(out, outside)) - (await spread(img, outside)))).toBeLessThan(10);
    expect((await sharp(out).metadata()).exif).toBeUndefined();
  });

  it('turns the photo upright and smaller before it is looked at and kept', async () => {
    const redactor = new ContractRedactor({ get: () => undefined } as any);
    const seen: Array<{ width?: number; height?: number }> = [];
    redactor.detect = async (jpeg) => { seen.push(await sharp(jpeg).metadata()); return [{ kind: 'name', x0: 0, y0: 0, x1: 500, y1: 100 }]; };
    const tall = await sharp(await page(1200, 1800)).resize(3000, 4500).toBuffer();
    const { buffer, regions } = await redactor.redact(tall);
    expect(regions).toBe(1);
    expect(seen[0]).toMatchObject({ width: 1045, height: 1568 });
    expect(await sharp(buffer).metadata()).toMatchObject({ format: 'jpeg', width: 1600, height: 2400 });
    expect(redactor.ready).toBe(false); // no key: nothing would be kept
  });
});
