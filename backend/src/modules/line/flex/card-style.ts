/**
 * The look every CareLink card in LINE shares: cream paper, cocoa ink, soft tinted tiles, the
 * app's stickers (served from FRONTEND_ORIGIN/line) and one sun-yellow main button.
 */
export const C = {
  ink: '#633A28', ink2: '#805E4C', rule: '#E8D5BE', raised: '#FEFCF7', paper: '#FDF9EA',
  sun: '#FED139', sunSoft: '#FEF1BE', okSoft: '#E3F2E0', ok: '#3E7A4A', sky: '#E0ECFD',
  peach: '#FEE4CD', well: '#F9EDD9', alert: '#B4533A', lilac: '#ECE4F6',
};

/** The HTTPS origin the stickers are served from (first https entry of FRONTEND_ORIGIN). */
export function assetBase(): string | null {
  return (process.env.FRONTEND_ORIGIN || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).find((s) => s.startsWith('https://')) || null;
}

export const text = (t: string, o: Record<string, any> = {}) => ({ type: 'text', text: t, color: C.ink, wrap: true, ...o });

export const pill = (t: string, bg: string, color = C.ink) => ({
  type: 'box', layout: 'vertical', flex: 0, backgroundColor: bg, cornerRadius: 'xxl',
  paddingStart: 'md', paddingEnd: 'md', paddingTop: 'xs', paddingBottom: 'xs',
  contents: [text(t, { size: 'xs', color, wrap: false })],
});

/** A sticker in a tinted round tile; an empty tile when there is no image host. */
export const stickerTile = (base: string | null, name: string, tint: string, size = 44) => ({
  type: 'box', layout: 'vertical', flex: 0, width: `${size}px`, height: `${size}px`, cornerRadius: `${Math.round(size / 2)}px`,
  backgroundColor: tint, justifyContent: 'center', alignItems: 'center',
  contents: base ? [{ type: 'image', url: `${base}/line/${name}.png`, size: `${size - 10}px`, aspectMode: 'fit', aspectRatio: '1:1' }] : [{ type: 'filler' }],
});

/** A big rounded sun-yellow button with cocoa text (LINE's own buttons only come in white text). */
export const sunButton = (label: string, action: Record<string, any>) => ({
  type: 'box', layout: 'vertical', backgroundColor: C.sun, cornerRadius: 'xxl', paddingTop: 'md', paddingBottom: 'md',
  action, contents: [text(label, { weight: 'bold', size: 'md', align: 'center', wrap: false })],
});

/** A quieter rounded button on a cream tile, for the second choice next to the main one. */
export const softButton = (label: string, action: Record<string, any>) => ({
  type: 'box', layout: 'vertical', backgroundColor: C.well, cornerRadius: 'xxl', paddingTop: 'md', paddingBottom: 'md',
  action, contents: [text(label, { size: 'md', align: 'center', wrap: false })],
});

export const linkButton = (label: string, color: string, action: Record<string, any>) => ({
  type: 'button', style: 'link', height: 'sm', color, action: { ...action, label },
});

/** A label / value row inside a soft well. */
export const factRow = (label: string, value: string, strong = false) => ({
  type: 'box', layout: 'horizontal', spacing: 'md',
  contents: [text(label, { size: 'sm', color: C.ink2, flex: 2, wrap: false }), text(value, { size: 'sm', flex: 5, weight: strong ? 'bold' : 'regular' })],
});

/** Sticker tile, a small line above the title, the title, and a status pill. */
export const cardHeader = (base: string | null, o: { sticker: string; tint: string; kicker: string; title: string; tag?: { text: string; bg: string; color?: string } }) => ({
  type: 'box', layout: 'horizontal', spacing: 'md', alignItems: 'center',
  contents: [
    stickerTile(base, o.sticker, o.tint, 52),
    {
      type: 'box', layout: 'vertical', flex: 1, spacing: 'xs',
      // The tag sits on the small line above, so the title has the whole width and does not
      // wrap one character onto a line of its own.
      contents: [
        o.tag
          ? { type: 'box', layout: 'horizontal', spacing: 'sm', alignItems: 'center', contents: [text(o.kicker, { size: 'xs', color: C.ink2, flex: 1 }), pill(o.tag.text, o.tag.bg, o.tag.color)] }
          : text(o.kicker, { size: 'xs', color: C.ink2 }),
        text(o.title, { size: 'lg', weight: 'bold' }),
      ],
    },
  ],
});

export const bubble = (body: any[], footer: any[] = []) => ({
  type: 'bubble', size: 'mega',
  styles: { body: { backgroundColor: C.paper }, footer: { backgroundColor: C.paper } },
  body: { type: 'box', layout: 'vertical', spacing: 'md', paddingAll: 'lg', contents: body },
  ...(footer.length ? { footer: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: 'md', paddingTop: 'none', contents: footer } } : {}),
});
