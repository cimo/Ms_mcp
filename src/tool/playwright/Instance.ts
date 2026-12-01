// Source
import * as helperSrc from "../../HelperSrc.js";
import Session from "../../Session.js";

const protocol = helperSrc.localeFromEnvName() === "jp" ? "https" : "http";

export const sessionAutomateTest = new Session(`${protocol}://${helperSrc.DOMAIN}:1044`);
