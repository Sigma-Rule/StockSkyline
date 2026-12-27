// Runs before anything is drawn, so the first thing on screen is already in the right colours.
document.documentElement.dataset.theme = window.__look || "dark";
document.documentElement.dataset.system = /Mac/.test(navigator.userAgent) ? "mac" : /Windows/.test(navigator.userAgent) ? "windows" : "linux";
