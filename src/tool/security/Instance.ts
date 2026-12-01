// Source
import * as helperSrc from "../../HelperSrc.js";
import Session from "../../Session.js";

const protocol = helperSrc.localeFromEnvName() === "jp" ? "https" : "http";

export const sessionScanner = new Session(`${protocol}://${helperSrc.DOMAIN}:1048`);
export const sessionAntivirus = new Session(`${protocol}://${helperSrc.DOMAIN}:1042`);
