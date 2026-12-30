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
