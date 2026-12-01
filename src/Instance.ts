import { Cr } from "@cimo/request/dist/src/Main.js";

// Source
import * as helperSrc from "./HelperSrc.js";
import Session from "./Session.js";

const protocol = helperSrc.localeFromEnvName() === "jp" ? "https" : "http";

export const api = new Cr(`${protocol}://${helperSrc.DOMAIN}:${helperSrc.SERVER_PORT}`);
export const sessionFileConverter = new Session(`${protocol}://${helperSrc.DOMAIN}:1043`);
export const sessionFileDataExtractor = new Session(`${protocol}://${helperSrc.DOMAIN}:1045`);

api.setRequestInterceptor((config: RequestInit) => {
    const clientIp = helperSrc.clientIpRead();

    return {
        ...config,
        headers: {
            ...config.headers,
            ...(clientIp ? { "X-Forwarded-For": clientIp } : {})
        }
    };
});

api.setResponseInterceptor((response: Response) => {
    if (response.status === 403 || response.status === 500) {
        helperSrc.writeLog("Instance.ts - setResponseInterceptor() - Error", response.status.toString());
    }

    return response;
});
