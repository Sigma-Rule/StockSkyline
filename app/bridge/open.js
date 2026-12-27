// Starts the app. If it can't start, says so instead of leaving an empty window.
import("./start.js").catch((e) => {
  console.error(e);
  const say = document.querySelector("#splash p");
  if (say) say.textContent = `Something stopped the app from opening. Close it and open it again. (${e?.message || e})`;
});
