import { Cr } from "@cimo/request/dist/src/Main.js";

// Source
import * as helperSrc from "./HelperSrc.js";
import * as modelHelperSrc from "./model/HelperSrc.js";

export default class Session {
    // Variable
    private url: string;
    private cookie: string;
    private promiseLogin: Promise<void> | undefined;

    api: Cr;

    // Method
    private login = (): Promise<void> => {
        if (this.promiseLogin === undefined) {
            this.promiseLogin = this.api
                .get<modelHelperSrc.IapiResponse>("/login", {
                    headers: {
                        "Content-Type": "application/json",
                        Accept: "application/json"
                    }
                })
                .then(() => {})
                .catch((error: Error) => {
                    helperSrc.writeLog(`Session.ts - login() - ${this.url} - catch()`, error.message);
                })
                .finally(() => {
                    this.promiseLogin = undefined;
                });
        }

        return this.promiseLogin;
    };

    constructor(url: string) {
        this.url = url;
        this.cookie = "";
        this.promiseLogin = undefined;

        this.api = new Cr(this.url);

        this.api.setRequestInterceptor((config: RequestInit) => {
            const clientIp = helperSrc.clientIpRead();

            return {
                ...config,
                headers: {
                    ...config.headers,
                    ...(this.cookie ? { Cookie: this.cookie } : {}),
                    ...(clientIp ? { "X-Forwarded-For": clientIp } : {})
                }
            };
        });

        this.api.setResponseInterceptor((response: Response) => {
            const cookieHeader = response.headers.get("set-cookie");

            if (cookieHeader) {
                const cookieSplit = cookieHeader.split(";")[0];

                let cookieValue: string | undefined;

                if (cookieSplit && cookieSplit.includes("=")) {
                    cookieValue = cookieSplit.split("=")[1].trim();
                }

                if (cookieValue) {
                    this.cookie = cookieSplit;
                }
            }

            if (response.status === 401) {
                this.cookie = "";
            }

            if (response.status === 403 || response.status === 500) {
                helperSrc.writeLog(`Session.ts - setResponseInterceptor() - ${this.url} - Error`, response.status.toString());
            }

            return response;
        });
    }

    execute = async <T>(callback: () => Promise<T>): Promise<T> => {
        if (this.cookie === "") {
            await this.login();
        }

        let result = await callback();

        if (this.cookie === "") {
            await this.login();

            result = await callback();
        }

        return result;
    };
}
