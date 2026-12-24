import Path from "path";

// Source
import * as helperSrc from "../../HelperSrc.js";
import * as instance from "./Instance.js";
import * as modelHelperSrc from "../../model/HelperSrc.js";

// Method
const messageNotAvailable = "Service not available.";
const messageJobNotFound = "Job not found.";
const codeNotSentList = [
    "ECONNREFUSED",
    "ENOTFOUND",
    "EAI_AGAIN",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "UND_ERR_CONNECT_TIMEOUT",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE"
];

const stateStart = (error: Error): string => {
    let result = "unknown";

    if (typeof error.cause === "number") {
        result = "refused";
    } else if (error.cause instanceof Error) {
        const code = (error.cause as NodeJS.ErrnoException).code;

        if (code && (codeNotSentList.includes(code) || code.includes("CERT"))) {
            result = "refused";
        }
    }

    return result;
};

const stateCheck = (error: Error): string => {
    return error.cause === 500 ? "error" : "unknown";
};

const apiStore = async (formData: FormData): Promise<modelHelperSrc.IactionOperation> => {
    return instance.sessionFileGraphify.api
        .post<modelHelperSrc.IapiResponse>("/api/store", {}, formData)
        .then((resultApi) => {
            const data = resultApi.data;

            return data.response;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Process.ts - apiStore() - catch()", error.message);

            return { state: stateStart(error), message: messageNotAvailable };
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

            return { state: stateCheck(error), message: messageNotAvailable };
        });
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

            return { state: stateStart(error), message: messageNotAvailable };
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

            return { state: stateStart(error), message: messageNotAvailable };
        });
};

const apiRenameCheck = async (uniqueId: string): Promise<modelHelperSrc.IactionOperation> => {
    return instance.sessionFileGraphify.api
        .post<modelHelperSrc.IapiResponse>(
            "/api/rename-check",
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
            helperSrc.writeLog("Process.ts - apiRenameCheck() - catch()", error.message);

            return { state: stateCheck(error), message: messageNotAvailable };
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

const jobResult = async (
    apiStart: () => Promise<modelHelperSrc.IactionOperation>,
    isStartRepeat: boolean,
    apiCheck: (uniqueId: string) => Promise<modelHelperSrc.IactionOperation>
): Promise<modelHelperSrc.IactionOperation> => {
    let uniqueId = "";

    let result = await instance.sessionFileGraphify.execute(apiStart);

    let isRunning = result.state === "ok" || (result.state === "unknown" && isStartRepeat);

    while (isRunning) {
        if (uniqueId === "" && result.state === "ok") {
            uniqueId = result.data as string;
        } else {
            await new Promise((resolve) => setTimeout(resolve, 3 * 1000));
        }

        if (uniqueId === "") {
            result = await instance.sessionFileGraphify.execute(apiStart);

            isRunning = result.state === "ok" || result.state === "unknown" || result.state === "refused";
        } else {
            result = await instance.sessionFileGraphify.execute(() => apiCheck(uniqueId));

            isRunning = result.state === "queued" || result.state === "running" || result.state === "unknown";

            if (result.state === "ko" && result.message === messageJobNotFound) {
                uniqueId = "";

                isRunning = isStartRepeat;
            }
        }
    }

    return result;
};

const markWrite = async (pathCurrent: string, name: string): Promise<void> => {
    await helperSrc.fileOrFolderDelete(`${pathCurrent}${name === ".fail" ? ".graphify_done" : ".fail"}`);

    await helperSrc.fileWriteStream(`${pathCurrent}${name}`, Buffer.from(""));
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

    await helperSrc.fileOrFolderDelete(`${pathCurrent}.fail`);

    const fileReadStream = await helperSrc.fileReadStream(`${pathCurrent}result.md`);

    if (!Buffer.isBuffer(fileReadStream)) {
        helperSrc.writeLog("Process.ts - databaseStore() - fileReadStream()", fileReadStream.toString());

        await markWrite(pathCurrent, ".fail");

        return "ko";
    }

    const formData = new FormData();
    formData.append("file", new Blob([Buffer.from(fileReadStream)]), "result.md");
    formData.append("owner", mcpSessionId);
    formData.append("fileName", fileName);

    const resultStore = await jobResult(() => apiStore(formData), false, apiStoreCheck);

    if (resultStore.state === "ok") {
        await markWrite(pathCurrent, ".graphify_done");

        await htmlGenerate(mcpSessionId);
    } else if (resultStore.state !== "refused" || !(await helperSrc.fileOrFolderExists(`${pathCurrent}.graphify_done`))) {
        await markWrite(pathCurrent, ".fail");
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

        return resultDelete.state;
    }

    if (resultDelete.data === "ok") {
        await htmlGenerate(mcpSessionId);
    }

    return resultDelete.data as string;
};

export const databaseRename = async (mcpSessionId: string, fileNameNew: string, fileName: string): Promise<string> => {
    const resultRename = await jobResult(() => apiRename(mcpSessionId, fileNameNew, fileName), true, apiRenameCheck);

    if (resultRename.state !== "updated" && resultRename.state !== "missing") {
        helperSrc.writeLog("Process.ts - databaseRename() - apiRename()", resultRename.message.toString());

        return resultRename.state === "ko" ? "ko" : "error";
    }

    return resultRename.state;
};
