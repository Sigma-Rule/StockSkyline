// The few things that differ between the app and its tests.
export const settings = {
  offline: false, // true: no internet, use `examples` instead
  examples: {}, // example prices for offline use: { bars, crypto, us }
  timeout: 10000, // how long one request may take, in milliseconds
  // Where an indicator you wrote is run from. Code can only be loaded from an address, so it gets one.
  codeUrl: (code) => URL.createObjectURL(new Blob([code], { type: "text/javascript" })),
};
