// Source
import * as helperSrc from "../../HelperSrc.js";
import * as instance from "./Instance.js";
import * as modelHelperSrc from "../../model/HelperSrc.js";

const apiListTest = async (): Promise<string> => {
    return instance.sessionAutomateTest.api
        .get<modelHelperSrc.IapiResponse>("/api/list-test", {
            headers: {
                "Content-Type": "application/json",
                Accept: "application/json"
            }
        })
        .then((resultApi) => {
            const data = resultApi.data;

            if (data.response.state !== "ok") {
                helperSrc.writeLog("Test.ts - apiListTest() - Error", data.response.message as string);

                return "ko";
            }

            return JSON.parse(data.response.data as string);
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Test.ts - apiListTest() - catch()", error.message);

            return "ko";
        });
};

const apiRun = async (file: string, browser = "desktop_chrome"): Promise<string> => {
    return instance.sessionAutomateTest.api
        .post<modelHelperSrc.IapiResponse>(
            "/api/run",
            {
                headers: {
                    "Content-Type": "application/json",
                    Accept: "application/json"
                }
            },
            {
                file,
                browser
            }
        )

        .then((resultApi) => {
            const data = resultApi.data;

            if (data.response.state !== "ok") {
                helperSrc.writeLog("Test.ts - apiRun() - Error", data.response.message as string);

                return "ko";
            }

            return JSON.parse(data.response.data as string);
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Test.ts - apiRun() - catch()", error.message);

            return "ko";
        });
};

const apiListVideo = async (video: string): Promise<string> => {
    return instance.sessionAutomateTest.api
        .post<modelHelperSrc.IapiResponse>(
            "/api/list-video",
            {
                headers: {
                    "Content-Type": "application/json",
                    Accept: "application/json"
                }
            },
            {
                video
            }
        )
        .then((resultApi) => {
            const data = resultApi.data;

            if (data.response.state !== "ok") {
                helperSrc.writeLog("Test.ts - apiListVideo() - Error", data.response.message as string);

                return "ko";
            }

            return JSON.parse(data.response.data as string);
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Test.ts - apiListVideo() - catch()", error.message);

            return "ko";
        });
};

export const execute = async (action: string, file?: string, video?: string, browser?: string): Promise<unknown> => {
    let result: unknown = "";

    if (action === "listTest") {
        result = await instance.sessionAutomateTest.execute(() => apiListTest());
    } else if (action === "run" && file && browser) {
        result = await instance.sessionAutomateTest.execute(() => apiRun(file, browser));
    } else if (action === "listVideo" && video) {
        result = await instance.sessionAutomateTest.execute(() => apiListVideo(video));
    }

    if (result === "ko") {
        helperSrc.writeLog("Tester.ts - execute() - api()", "Service not available.");

        result = { message: "Service not available." };
    }

    return result;
};
