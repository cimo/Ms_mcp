// Source
import * as helperSrc from "../../HelperSrc.js";
import * as instance from "./Instance.js";
import * as modelHelperSrc from "../../model/HelperSrc.js";

const apiCheck = async (mode: string, target: string): Promise<string> => {
    return instance.sessionScanner.api
        .post<modelHelperSrc.IapiResponse>(
            "/api/check",
            {
                headers: {
                    "Content-Type": "application/json"
                }
            },
            { mode, target }
        )
        .then((resultApi) => {
            const data = resultApi.data;

            if (data.response.state !== "ok") {
                return data.response.message as string;
            }

            return Buffer.from(data.response.data as string, "base64").toString("utf-8");
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Scanner.ts - apiCheck() - catch()", error.message);

            return "ko";
        });
};

export const execute = async (mode: string, target: string): Promise<string> => {
    let result = await instance.sessionScanner.execute(() => apiCheck(mode, target));

    if (result === "ko") {
        helperSrc.writeLog("Scanner.ts - execute() - apiCheck()", "Service not available.");

        result = "Service not available.";
    }

    return result;
};
