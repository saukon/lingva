// Legacy callers expect async minify(html, options), not SWC's result object.
// Use a parser-based implementation. Keep SSR hydration comments, text and
// attributes intact unless a caller expressly requests the safe mapped option.
// Never invoke the old regex-based HTML minifiers or run a custom regex on HTML.
module.exports.minify = async function minify(input, options = {}) {
  if (typeof input !== 'string') throw new TypeError('HTML input must be a string');
  const { minify: swcMinify } = require('@swc/html');
  const result = await swcMinify(Buffer.from(input), {
    collapseWhitespaces: options.collapseWhitespace === true ? 'conservative' : 'none',
    removeComments: options.removeComments === true,
    preserveComments: [],
    removeEmptyMetadataElements: false,
    removeEmptyAttributes: false,
    removeRedundantAttributes: 'none',
    normalizeAttributes: false,
    collapseBooleanAttributes: false,
    sortSpaceSeparatedAttributeValues: false,
    sortAttributes: false,
    tagOmission: false,
    quotes: true,
    selfClosingVoidElements: options.keepClosingSlash === true,
    minifyConditionalComments: false,
    // Inline scripts/styles and custom template fragments are deliberately
    // not transformed; JS/CSS asset minification remains in their own plugins.
    minifyJs: false,
    minifyCss: false,
    minifyJson: false,
  });
  if (result.errors?.length) {
    throw new Error('HTML minification failed: ' + result.errors.map((error) => error.message).join('; '));
  }
  return result.code;
};
