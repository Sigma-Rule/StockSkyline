// Indian indices this app knows by name. `nse` is the name in NSE's daily index file, `yahoo` the
// free chart, `upstox` the key on your own Upstox connection. `group` places it on the Markets page.
const I = (id, name, nse, yahoo, upstox, group) => ({ id, name, nse, yahoo, upstox, group });

export const INDICES = [
  I("NSE:NIFTY", "Nifty 50", "Nifty 50", "^NSEI", "NSE_INDEX|Nifty 50", "headline"),
  I("NSE:BANKNIFTY", "Nifty Bank", "Nifty Bank", "^NSEBANK", "NSE_INDEX|Nifty Bank", "headline"),
  I("BSE:SENSEX", "BSE Sensex", null, "^BSESN", "BSE_INDEX|SENSEX", "headline"),
  I("NSE:FINNIFTY", "Nifty Financial Services", "Nifty Financial Services", "NIFTY_FIN_SERVICE.NS", "NSE_INDEX|Nifty Fin Service", "sector"),
  I("NSE:MIDCPNIFTY", "Nifty Midcap Select", "Nifty Midcap Select", null, "NSE_INDEX|NIFTY MID SELECT", "broad"),
  I("NSE:INDIAVIX", "India VIX", "India VIX", "^INDIAVIX", "NSE_INDEX|India VIX", "headline"),
  I("NSE:NIFTYNXT50", "Nifty Next 50", "Nifty Next 50", null, "NSE_INDEX|Nifty Next 50", "broad"),
  I("NSE:NIFTY100", "Nifty 100", "Nifty 100", null, "NSE_INDEX|Nifty 100", "broad"),
  I("NSE:NIFTY500", "Nifty 500", "Nifty 500", "^CRSLDX", "NSE_INDEX|Nifty 500", "broad"),
  I("NSE:MIDCAP100", "Nifty Midcap 100", "NIFTY Midcap 100", "NIFTY_MIDCAP_100.NS", "NSE_INDEX|NIFTY MIDCAP 100", "broad"),
  I("NSE:SMALLCAP100", "Nifty Smallcap 100", "NIFTY Smallcap 100", "^CNXSC", "NSE_INDEX|NIFTY SMLCAP 100", "broad"),
  I("NSE:MICROCAP250", "Nifty Microcap 250", "Nifty Microcap 250", null, "NSE_INDEX|NIFTY MICROCAP250", "broad"),
  I("NSE:CNXIT", "Nifty IT", "Nifty IT", "^CNXIT", "NSE_INDEX|Nifty IT", "sector"),
  I("NSE:CNXAUTO", "Nifty Auto", "Nifty Auto", "^CNXAUTO", "NSE_INDEX|Nifty Auto", "sector"),
  I("NSE:CNXPHARMA", "Nifty Pharma", "Nifty Pharma", "^CNXPHARMA", "NSE_INDEX|Nifty Pharma", "sector"),
  I("NSE:CNXFMCG", "Nifty FMCG", "Nifty FMCG", "^CNXFMCG", "NSE_INDEX|Nifty FMCG", "sector"),
  I("NSE:CNXMETAL", "Nifty Metal", "Nifty Metal", "^CNXMETAL", "NSE_INDEX|Nifty Metal", "sector"),
  I("NSE:CNXREALTY", "Nifty Realty", "Nifty Realty", "^CNXREALTY", "NSE_INDEX|Nifty Realty", "sector"),
  I("NSE:CNXENERGY", "Nifty Energy", "Nifty Energy", "^CNXENERGY", "NSE_INDEX|Nifty Energy", "sector"),
  I("NSE:CNXPSUBANK", "Nifty PSU Bank", "Nifty PSU Bank", "^CNXPSUBANK", "NSE_INDEX|Nifty PSU Bank", "sector"),
  I("NSE:NIFTYPVTBANK", "Nifty Private Bank", "Nifty Private Bank", null, "NSE_INDEX|Nifty Pvt Bank", "sector"),
  I("NSE:CNXMEDIA", "Nifty Media", "Nifty Media", "^CNXMEDIA", "NSE_INDEX|Nifty Media", "sector"),
  I("NSE:CNXINFRA", "Nifty Infrastructure", "Nifty Infrastructure", "^CNXINFRA", "NSE_INDEX|Nifty Infra", "sector"),
  I("NSE:NIFTYOILGAS", "Nifty Oil & Gas", "Nifty Oil & Gas", null, "NSE_INDEX|NIFTY OIL AND GAS", "sector"),
  I("NSE:NIFTYHEALTHCARE", "Nifty Healthcare", "Nifty Healthcare Index", null, "NSE_INDEX|NIFTY HEALTHCARE", "sector"),
  I("NSE:NIFTYCONSRDURBL", "Nifty Consumer Durables", "Nifty Consumer Durables", null, "NSE_INDEX|NIFTY CONSR DURBL", "sector"),
  I("NSE:NIFTYCHEMICALS", "Nifty Chemicals", "Nifty Chemicals", null, "NSE_INDEX|Nifty Chemicals", "sector"),
  I("NSE:NIFTYDEFENCE", "Nifty India Defence", "Nifty India Defence", null, "NSE_INDEX|Nifty Ind Defence", "sector"),
  I("NSE:NIFTYCAPMARKET", "Nifty Capital Markets", "Nifty Capital Markets", null, "NSE_INDEX|Nifty Capital Mkt", "sector"),
];
export const INDEX_BY_ID = new Map(INDICES.map((i) => [i.id, i]));

// What people type for an index.
export const INDEX_ALIASES = {
  NIFTY50: "NSE:NIFTY", "NIFTY 50": "NSE:NIFTY", NIFTYBANK: "NSE:BANKNIFTY", BANKNIFTY: "NSE:BANKNIFTY",
  NIFTY: "NSE:NIFTY", SENSEX: "BSE:SENSEX", INDIAVIX: "NSE:INDIAVIX", FINNIFTY: "NSE:FINNIFTY",
  MIDCPNIFTY: "NSE:MIDCPNIFTY",
  "^NSEI": "NSE:NIFTY", "^NSEBANK": "NSE:BANKNIFTY", "^BSESN": "BSE:SENSEX",
};
