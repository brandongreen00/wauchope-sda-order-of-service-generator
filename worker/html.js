// The HTML tree adapter for src/prefill/mime.js in the Worker. Workers have no DOMParser, so the
// email's HTML is parsed with parse5, a pure-JS parser that follows the WHATWG HTML parsing
// algorithm the browsers' DOMParser uses, so both give the same tree and the same lines
// (test/worker/html.test.js checks this over every fixture).
import { parse } from 'parse5';

function findBody(node) {
  for (const child of node.childNodes ?? []) {
    if (child.nodeName === 'html') {
      return (child.childNodes ?? []).find((c) => c.nodeName === 'body') ?? null;
    }
  }
  return null;
}

export const parse5Html = {
  body: (html) => findBody(parse(html)),
  // A <template>'s children live in its content fragment, as in the DOM, so childNodes is empty.
  children: (node) => node.childNodes ?? [],
  isText: (node) => node.nodeName === '#text',
  isElement: (node) => typeof node.tagName === 'string',
  text: (node) => node.value,
  tag: (node) => node.tagName.toUpperCase(),
  attr: (node, name) => node.attrs.find((a) => a.name === name)?.value ?? null,
};
