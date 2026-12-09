// Source
import * as helperSrc from "./HelperSrc.js";
import Session from "./Session.js";

const protocol = helperSrc.localeFromEnvName() === "jp" ? "https" : "http";

export const sessionFileConverter = new Session(`${protocol}://${helperSrc.DOMAIN}:1043`);
export const sessionFileDataExtractor = new Session(`${protocol}://${helperSrc.DOMAIN}:1045`);
