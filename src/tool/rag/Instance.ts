import { AsyncLocalStorage } from "async_hooks";
import { Cr } from "@cimo/request/dist/src/Main.js";

// Source
import * as helperSrc from "../../HelperSrc.js";
import * as model from "./Model.js";

const protocol = helperSrc.localeFromEnvName() === "jp" ? "https" : "http";
const requestContext = new AsyncLocalStorage<model.IinstanceContext>();

export const apiFileGraphify = new Cr(`${protocol}://${helperSrc.DOMAIN}:1049`);

export const runWithContext = <T>(callback: () => Promise<T>): Promise<T> => {
    return requestContext.run({}, callback);
};

apiFileGraphify.setRequestInterceptor((config: RequestInit) => {
    const store = requestContext.getStore();
    const cookie = store && store.cookieFileGraphify ? store.cookieFileGraphify : "";

    return {
        ...config,
        headers: {
            ...config.headers,
            ...(cookie ? { Cookie: cookie } : {})
        }
    };
});

apiFileGraphify.setResponseInterceptor((response: Response) => {
    const store = requestContext.getStore();
    const cookie = response.headers.get("set-cookie");

    if (store && cookie) {
        const cookieSplit = cookie.split(";")[0];

        let cookieValue: string | undefined;

        if (cookieSplit && cookieSplit.includes("=")) {
            cookieValue = cookieSplit.split("=")[1].trim();
        }

        if (cookieValue) {
            store.cookieFileGraphify = cookieSplit;
        }

        if (response.url.endsWith("/logout")) {
            delete store.cookieFileGraphify;
        }
    }

    if (response.status === 403 || response.status === 500) {
        helperSrc.writeLog("Instance.ts - setResponseInterceptor() - Error", response.status.toString());
    }

    return response;
});
