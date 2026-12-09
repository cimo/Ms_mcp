// Source
import * as helperSrc from "../../HelperSrc.js";
import * as instance from "./Instance.js";
import * as modelHelperSrc from "../../model/HelperSrc.js";

const apiListTest = async (): Promise<unknown> => {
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
                helperSrc.writeLog("Tester.ts - apiListTest() - Error", data.response.message as string);

                return { message: data.response.message };
            }

            const dataObject = JSON.parse(data.response.data as string) as { nameList: string[] };

            if (dataObject.nameList.length === 0) {
                return { message: "No tests found." };
            }

            return dataObject;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Tester.ts - apiListTest() - catch()", error.message);

            return "ko";
        });
};

const apiRun = async (file: string, browser = "desktop_chrome"): Promise<unknown> => {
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
                helperSrc.writeLog("Tester.ts - apiRun() - Error", data.response.message as string);

                return { message: data.response.message };
            }

            return JSON.parse(data.response.data as string);
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Tester.ts - apiRun() - catch()", error.message);

            return "ko";
        });
};

const apiListVideo = async (video: string): Promise<unknown> => {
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
                helperSrc.writeLog("Tester.ts - apiListVideo() - Error", data.response.message as string);

                return { message: data.response.message };
            }

            const dataObject = JSON.parse(data.response.data as string) as { nameList: string[] };

            if (dataObject.nameList.length === 0) {
                return { message: "No videos found." };
            }

            return dataObject;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Tester.ts - apiListVideo() - catch()", error.message);

            return "ko";
        });
};

export const execute = async (action: string, file?: string, video?: string, browser?: string): Promise<unknown> => {
    let result: unknown = "";

    if (action === "listTest") {
        result = await instance.sessionAutomateTest.execute(() => apiListTest());
    } else if (action === "run" && !file) {
        result = { message: "The test file name is missing." };
    } else if (action === "run" && file && browser) {
        result = await instance.sessionAutomateTest.execute(() => apiRun(file, browser));
    } else if (action === "run" && file) {
        result = await instance.sessionAutomateTest.execute(() => apiRun(file));
    } else if (action === "listVideo" && !video) {
        result = { message: "The video name is missing." };
    } else if (action === "listVideo" && video) {
        result = await instance.sessionAutomateTest.execute(() => apiListVideo(video));
    } else {
        result = { message: "The action is missing or invalid." };
    }

    if (result === "ko") {
        helperSrc.writeLog("Tester.ts - execute() - api()", "Service not available.");

        result = { message: "Service not available." };
    }

    return result;
};
