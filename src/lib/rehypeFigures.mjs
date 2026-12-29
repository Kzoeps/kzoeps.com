// Turn a markdown image into a <figure>. `![alt](/img.jpg "caption")` becomes
// <figure><img><figcaption>caption</figcaption></figure>; a trailing #small
// (or any #tag) on the URL becomes an img-<tag> class on the figure.
export default function rehypeFigures() {
  return (tree) => {
    const visit = (node) => {
      if (!node.children) return;
      node.children = node.children.map((child) => {
        if (child.type !== 'element' || child.tagName !== 'img') {
          visit(child);
          return child;
        }
        const props = child.properties || {};
        let cls = '';
        if (typeof props.src === 'string' && props.src.includes('#')) {
          const [src, ...tags] = props.src.split('#');
          props.src = src;
          cls = tags.map((t) => `img-${t}`).join(' ');
        }
        let caption = null;
        if (props.title) {
          caption = {
            type: 'element',
            tagName: 'figcaption',
            properties: {},
            children: [{ type: 'text', value: String(props.title) }],
          };
          delete props.title;
        }
        props.loading = 'lazy';
        props.decoding = 'async';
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
