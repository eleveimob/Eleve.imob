export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("npm:")) specifier = specifier.slice(4).replace(/@[^/@]+$/, "");
  return nextResolve(specifier, context);
}
