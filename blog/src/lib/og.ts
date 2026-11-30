import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { SITE } from './site';

export interface Card {
  eyebrow: string;
  title: string;
  description: string;
  url: string;
}

let cachedAssets: {
  regular: Buffer;
  bold: Buffer;
  logo: string;
} | null = null;

function resolveExisting(candidates: string[]): string {
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

async function loadAssets() {
  if (cachedAssets) return cachedAssets;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const cwd = process.cwd();
  const roots = [
    path.resolve(here, '../..'),
    path.resolve(here, '../../..'),
    path.resolve(cwd, 'blog'),
    cwd,
  ];

  const regularPath = resolveExisting(
    roots.map((r) => path.join(r, 'node_modules/@fontsource/courier-prime/files/courier-prime-latin-400-normal.woff')),
  );
  const boldPath = resolveExisting(
    roots.map((r) => path.join(r, 'node_modules/@fontsource/courier-prime/files/courier-prime-latin-700-normal.woff')),
  );
  const logoPath = resolveExisting([
    ...roots.map((r) => path.join(r, 'public/brand/logo.png')),
    ...roots.map((r) => path.join(r, 'dist/client/brand/logo.png')),
    ...roots.map((r) => path.join(r, 'dist/blog/brand/logo.png')),
  ]);

  const [regular, bold, logoBytes] = await Promise.all([
    readFile(regularPath),
    readFile(boldPath),
    readFile(logoPath),
  ]);
  cachedAssets = {
    regular,
    bold,
    logo: `data:image/png;base64,${logoBytes.toString('base64')}`,
  };
  return cachedAssets;
}

export async function renderOg(card: Card): Promise<Buffer> {
  const { regular, bold, logo } = await loadAssets();

  const tree = {
    type: 'div',
    props: {
      style: {
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        backgroundColor: '#000000',
        color: '#ffffff',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '56px 64px',
        fontFamily: 'Courier Prime',
        border: '1px solid #1e1e1e',
      },
      children: [
        {
          type: 'div',
          props: {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingBottom: '28px',
              borderBottom: '1px solid #292929',
            },
            children: [
              {
                type: 'img',
                props: {
                  src: logo,
                  width: 260,
                  height: 39,
                  style: { objectFit: 'contain' },
                },
              },
              {
                type: 'div',
                props: {
                  style: {
                    fontSize: '18px',
                    fontWeight: 700,
                    color: '#00ff41',
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                  },
                  children: card.eyebrow,
                },
              },
            ],
          },
        },
        {
          type: 'div',
          props: {
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
              width: '100%',
            },
            children: [
              {
                type: 'div',
                props: {
                  style: {
                    fontSize: card.title.length > 48 ? '42px' : '50px',
                    fontWeight: 700,
                    lineHeight: 1.15,
                    letterSpacing: '-0.02em',
                    color: '#ffffff',
                    width: '100%',
                  },
                  children: card.title,
                },
              },
              {
                type: 'div',
                props: {
                  style: {
                    fontSize: '21px',
                    fontWeight: 400,
                    lineHeight: 1.48,
                    color: '#b4b4b4',
                    width: '100%',
                  },
                  children: card.description,
                },
              },
            ],
          },
        },
        {
          type: 'div',
          props: {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingTop: '24px',
              borderTop: '1px solid #292929',
              fontSize: '17px',
              color: '#848484',
            },
            children: [
              {
                type: 'div',
                props: {
                  style: { color: '#00ff41', fontWeight: 700, letterSpacing: '0.06em' },
                  children: SITE.manifesto,
                },
              },
              {
                type: 'div',
                props: {
                  style: { color: '#d4d4d4' },
                  children: card.url.replace(/^https?:\/\//, ''),
                },
              },
            ],
          },
        },
      ],
    },
  };

  const svg = await satori(tree as Parameters<typeof satori>[0], {
    width: 1200,
    height: 630,
    fonts: [
      { name: 'Courier Prime', data: regular, weight: 400, style: 'normal' },
      { name: 'Courier Prime', data: bold, weight: 700, style: 'normal' },
    ],
  });

  const png = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
  return Buffer.from(png);
}
