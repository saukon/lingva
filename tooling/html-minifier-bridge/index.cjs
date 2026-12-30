// Existing webpack and Docusaurus consumers call an asynchronous minify API
// through require(). Delegate to the maintained upstream implementation;
// do not catch failures, change options, or fall back to vulnerable versions.
module.exports.minify = async function minify(input, options) {
  const implementation = await import('html-minifier');
  return implementation.minify(input, options);
};
