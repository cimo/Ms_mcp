// Source
import * as helperSrc from "../../HelperSrc.js";
import Session from "../../Session.js";

const protocol = helperSrc.localeFromEnvName() === "jp" ? "https" : "http";

export const sessionFileGraphify = new Session(`${protocol}://${helperSrc.DOMAIN}:1049`);
