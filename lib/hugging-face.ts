export function huggingFaceModel(host: string, path: string) {
  if (host !== "huggingface.co") return null;
  const match = /^\/([\w-]+)\/([\w.-]+)\/?$/.exec(path);
  if (!match || /^(?:api|blog|collections|datasets|docs|enterprise|front|join|learn|models|organizations|settings|spaces|tasks|users)$/i.test(match[1])) return null;
  return match[1] + "/" + match[2];
}

export function huggingFaceCover(model: string) {
  return "https://cdn-thumbnails.huggingface.co/social-thumbnails/models/" + model + ".png";
}
