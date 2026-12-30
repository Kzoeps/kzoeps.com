// Turn a markdown image into a <figure>, and swap the full-size original for
// the optimised webp variants written by scripts/optimize-images.mjs:
//   ![alt](/images/x.jpg "caption")  ->
//   <figure><img src="...-2000.webp" srcset="..." sizes="..." width height><figcaption>caption</figcaption></figure>
// A trailing #small (or any #tag) on the URL becomes an img-<tag> class.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Read from the project root: this module can be loaded through Vite's SSR
// transform, where import.meta.url no longer points at src/lib.
let manifest = {};
try {
  manifest = JSON.parse(readFileSync(join(process.cwd(), 'src/data/images.json'), 'utf8'));
} catch {
  // first run before images are generated: leave markdown images untouched
}

let videoManifest = {};
try {
  videoManifest = JSON.parse(readFileSync(join(process.cwd(), 'src/data/videos.json'), 'utf8'));
} catch {
  // no videos yet
}

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv)$/i;

function isExternal(href) {
  return typeof href === 'string' && /^https?:\/\//i.test(href);
}

export default function rehypeFigures() {
  return (tree) => {
    const visit = (node) => {
      if (!node.children) return;
      node.children = node.children.map((child) => {
        if (child.type === 'element' && child.tagName === 'a') {
          const props = child.properties || {};
          if (isExternal(props.href)) {
            props.target = '_blank';
            props.rel = ['noopener', 'noreferrer'];
            child.properties = props;
          }
          visit(child);
          return child;
        }
        if (child.type !== 'element' || child.tagName !== 'img') {
          visit(child);
          return child;
        }
        const props = child.properties || {};
        const originalTitle = props.title;
        let tags = [];
        if (typeof props.src === 'string' && props.src.includes('#')) {
          [props.src, ...tags] = props.src.split('#');
        }
        const cls = tags.map((t) => `img-${t}`).join(' ');

        const small = tags.includes('small');

        // Video: ![alt](/videos/<slug>/clip.mp4 "caption")
        // #small narrows the figure; #autoplay plays muted on loop (no controls).
        const video = videoManifest[props.src];
        if (video || (typeof props.src === 'string' && VIDEO_EXT.test(props.src))) {
          const meta = video ?? {
            mp4: props.src,
            poster: props.src.replace(VIDEO_EXT, '.jpg'),
            width: 1280,
            height: 720,
          };
          const autoplay = tags.includes('autoplay');
          const sources = [];
          if (meta.webm) sources.push({ type: 'element', tagName: 'source', properties: { src: meta.webm, type: 'video/webm' }, children: [] });
          if (meta.mp4) sources.push({ type: 'element', tagName: 'source', properties: { src: meta.mp4, type: 'video/mp4' }, children: [] });
          const videoProps = {
            controls: !autoplay,
            preload: autoplay ? 'auto' : 'metadata',
            poster: meta.poster,
            width: meta.width,
            height: meta.height,
            playsInline: true,
          };
          if (autoplay) {
            videoProps.autoplay = true;
            videoProps.loop = true;
            videoProps.muted = true;
          }
          let caption = null;
          if (originalTitle) {
            caption = {
              type: 'element',
              tagName: 'figcaption',
              properties: {},
              children: [{ type: 'text', value: String(originalTitle) }],
            };
          }
          delete props.title;
          return {
            type: 'element',
            tagName: 'figure',
            properties: cls ? { className: [cls] } : {},
            children: [
              { type: 'element', tagName: 'video', properties: videoProps, children: sources },
              ...(caption ? [caption] : []),
            ],
          };
        }

        const info = manifest[props.src];
        if (info) {
          props.src = `${info.base}${info.widths.at(-1)}.webp`;
          props.srcSet = info.widths.map((w) => `${info.base}${w}.webp ${w}w`).join(', ');
          props.sizes = small ? '(max-width: 640px) 100vw, 480px' : '(max-width: 900px) 100vw, 1216px';
          props.width = info.width;
          props.height = info.height;
        }
        props.loading = 'lazy';
        props.decoding = 'async';
        delete props.title;

        let caption = null;
        if (originalTitle) {
          caption = {
            type: 'element',
            tagName: 'figcaption',
            properties: {},
            children: [{ type: 'text', value: String(originalTitle) }],
          };
        }
        child.properties = props;
        const children = caption ? [child, caption] : [child];
        return {
          type: 'element',
          tagName: 'figure',
          properties: cls ? { className: [cls] } : {},
          children,
        };
      });
    };
    visit(tree);
  };
}
