import Path from "path";

// Source
import * as helperSrc from "../../HelperSrc.js";
import * as instance from "./Instance.js";
import * as modelHelperSrc from "../../model/HelperSrc.js";

// Method
const messageNotAvailable = "Service not available.";

const apiStore = async (formData: FormData): Promise<modelHelperSrc.IactionOperation> => {
    return instance.sessionFileGraphify.api
        .post<modelHelperSrc.IapiResponse>("/api/store", {}, formData)
        .then((resultApi) => {
            const data = resultApi.data;

            return data.response;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Process.ts - apiStore() - catch()", error.message);

            return { state: "error", message: messageNotAvailable };
        });
};

const apiStoreCheck = async (uniqueId: string): Promise<modelHelperSrc.IactionOperation> => {
    return instance.sessionFileGraphify.api
        .post<modelHelperSrc.IapiResponse>(
            "/api/store-check",
            {
                headers: {
                    "Content-Type": "application/json"
                }
            },
            { uniqueId }
        )
        .then((resultApi) => {
            const data = resultApi.data;

            return data.response;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Process.ts - apiStoreCheck() - catch()", error.message);

            return { state: "error", message: messageNotAvailable };
        });
};

const apiStoreResult = async (uniqueId: string): Promise<modelHelperSrc.IactionOperation> => {
    let resultStoreCheck = await apiStoreCheck(uniqueId);

    while (resultStoreCheck.state === "queued" || resultStoreCheck.state === "running") {
        await new Promise((resolve) => setTimeout(resolve, 3 * 1000));

        resultStoreCheck = await apiStoreCheck(uniqueId);
    }

    return resultStoreCheck;
};

const apiSearch = async (mcpSessionId: string, prompt: string, entityList: string[], rowList: number[]): Promise<modelHelperSrc.IactionOperation> => {
    return instance.sessionFileGraphify.api
        .post<modelHelperSrc.IapiResponse>(
            "/api/search",
            {
                headers: {
                    "Content-Type": "application/json"
                }
            },
            { owner: mcpSessionId, prompt, entityList, rowList }
        )
        .then((resultApi) => {
            const data = resultApi.data;

            return data.response;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Process.ts - apiSearch() - catch()", error.message);

            return { state: "error", message: messageNotAvailable };
        });
};

const apiDelete = async (mcpSessionId: string, fileName: string): Promise<modelHelperSrc.IactionOperation> => {
    return instance.sessionFileGraphify.api
        .post<modelHelperSrc.IapiResponse>(
            "/api/delete",
            {
                headers: {
                    "Content-Type": "application/json"
                }
            },
            { owner: mcpSessionId, fileName }
        )
        .then((resultApi) => {
            const data = resultApi.data;

            return data.response;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Process.ts - apiDelete() - catch()", error.message);

            return { state: "error", message: messageNotAvailable };
        });
};

const apiRename = async (mcpSessionId: string, fileNameNew: string, fileName: string): Promise<modelHelperSrc.IactionOperation> => {
    return instance.sessionFileGraphify.api
        .post<modelHelperSrc.IapiResponse>(
            "/api/rename",
            {
                headers: {
                    "Content-Type": "application/json"
                }
            },
            { owner: mcpSessionId, fileNameNew, fileName }
        )
        .then((resultApi) => {
            const data = resultApi.data;

            return data.response;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Process.ts - apiRename() - catch()", error.message);

            return { state: "error", message: messageNotAvailable };
        });
};

const apiHtmlGenerate = async (mcpSessionId: string): Promise<modelHelperSrc.IactionOperation> => {
    return instance.sessionFileGraphify.api
        .post<modelHelperSrc.IapiResponse>(
            "/api/html-generate",
            {
                headers: {
                    "Content-Type": "application/json"
                }
            },
            { owner: mcpSessionId }
        )
        .then((resultApi) => {
            const data = resultApi.data;

            return data.response;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Process.ts - apiHtmlGenerate() - catch()", error.message);

            return { state: "error", message: messageNotAvailable };
        });
};

export const htmlGenerate = async (mcpSessionId: string): Promise<string> => {
    const resultHtmlGenerate = await instance.sessionFileGraphify.execute(() => apiHtmlGenerate(mcpSessionId));

    if (resultHtmlGenerate.state !== "ok") {
        helperSrc.writeLog("Process.ts - htmlGenerate() - apiHtmlGenerate()", "Service not available.");

        return messageNotAvailable;
    }

    const fileWriteStream = await helperSrc.fileWriteStream(
        `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/graphify.html`,
        Buffer.from(resultHtmlGenerate.data as string)
    );

    if (typeof fileWriteStream !== "boolean") {
        helperSrc.writeLog("Process.ts - htmlGenerate() - fileWriteStream()", fileWriteStream.toString());
    }

    return "ok";
};

export const databaseStore = async (mcpSessionId: string, fileName: string): Promise<string> => {
    if (!helperSrc.checkPathChild(`${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`, Path.dirname(fileName))) {
        return "Invalid path.";
    }

    const pathCurrent = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/${Path.dirname(fileName)}/`;

    const fileReadStream = await helperSrc.fileReadStream(`${pathCurrent}result.md`);

    if (!Buffer.isBuffer(fileReadStream)) {
        helperSrc.writeLog("Process.ts - databaseStore() - fileReadStream()", fileReadStream.toString());

        await helperSrc.fileWriteStream(`${pathCurrent}.fail`, Buffer.from(""));

        return "ko";
    }

    const formData = new FormData();
    formData.append("file", new Blob([Buffer.from(fileReadStream)]), "result.md");
    formData.append("owner", mcpSessionId);
    formData.append("fileName", fileName);

    let resultStore = await instance.sessionFileGraphify.execute(() => apiStore(formData));

    if (resultStore.state === "ok") {
        resultStore = await apiStoreResult(resultStore.data as string);
    }

    if (resultStore.state === "ok") {
        await helperSrc.fileWriteStream(`${pathCurrent}.graphify_done`, Buffer.from(""));

        await htmlGenerate(mcpSessionId);
    } else if (resultStore.state === "ko") {
        await helperSrc.fileWriteStream(`${pathCurrent}.fail`, Buffer.from(""));
    }

    if (resultStore.state !== "ok" && resultStore.state !== "ko") {
        helperSrc.writeLog("Process.ts - databaseStore() - apiStore()", "Service not available.");

        return messageNotAvailable;
    }

    return resultStore.state;
};

export const databaseSearch = async (mcpSessionId: string, prompt: string, entityList: string[], rowList?: number[]): Promise<string> => {
    const resultSearch = await instance.sessionFileGraphify.execute(() => apiSearch(mcpSessionId, prompt, entityList, rowList ? rowList : []));

    if (resultSearch.state === "ko") {
        return JSON.stringify({ message: resultSearch.message });
    }

    if (resultSearch.state !== "ok") {
        helperSrc.writeLog("Process.ts - databaseSearch() - apiSearch()", "Service not available.");

        return JSON.stringify({ message: messageNotAvailable });
    }

    return JSON.stringify(resultSearch.data);
};

export const databaseDelete = async (mcpSessionId: string, fileName: string): Promise<string> => {
    const resultDelete = await instance.sessionFileGraphify.execute(() => apiDelete(mcpSessionId, fileName));

    if (resultDelete.state !== "ok") {
        helperSrc.writeLog("Process.ts - databaseDelete() - apiDelete()", "Service not available.");

        return messageNotAvailable;
    }

    if (resultDelete.data === "ok") {
        await htmlGenerate(mcpSessionId);
    }

    return resultDelete.data as string;
};

export const databaseRename = async (mcpSessionId: string, fileNameNew: string, fileName: string): Promise<string> => {
    const resultRename = await instance.sessionFileGraphify.execute(() => apiRename(mcpSessionId, fileNameNew, fileName));

    if (resultRename.state !== "ok") {
        helperSrc.writeLog("Process.ts - databaseRename() - apiRename()", "Service not available.");

        return "error";
    }

    return resultRename.data as string;
};
