import React, { useEffect, useRef } from 'react';
import renderMathInElement from 'katex/contrib/auto-render';

const DELIMITERS = [
  { left: '$$', right: '$$', display: true },
  { left: '$', right: '$', display: false },
  { left: '\\(', right: '\\)', display: false },
  { left: '\\[', right: '\\]', display: true },
];

/** A string with `$math$` in it. Anything else passes through unchanged. */
export default function MathText({ children }) {
  const ref = useRef(null);

  useEffect(() => {
    if (ref.current) renderMathInElement(ref.current, { delimiters: DELIMITERS, throwOnError: false });
  }, [children]);

  if (typeof children !== 'string') return children ?? null;
  // KaTeX rewrites the element, so new text needs a new element.
  return <span key={children} ref={ref}>{children}</span>;
}
