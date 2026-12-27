/** Asks where to save a file, then saves it. False when the person cancels. */
export async function saveFile(name, content) {
  const bytes = new Uint8Array(await new Response(content).arrayBuffer());
  return window.__TAURI__.core.invoke("save_file", bytes, { headers: { name: encodeURIComponent(name) } });
}
