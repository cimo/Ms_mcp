// Source
import * as helperSrc from "../HelperSrc.js";
import * as instance from "../Instance.js";
import * as modelHelperSrc from "../model/HelperSrc.js";

export default class Document {
    // Variable

    // Method
    private apiToPdf = async (signal: AbortSignal, formData: FormData): Promise<modelHelperSrc.IactionOperation> => {
        return instance.sessionFileConverter.api
            .post<modelHelperSrc.IapiResponse>("/api/toPdf", { signal }, formData)
            .then((resultApi) => {
                const data = resultApi.data;

                if (data.response.state !== "ok") {
                    helperSrc.writeLog("Document.ts - apiToPdf() - Error", data.response.message as string);
                }

                return data.response;
            })
            .catch((error: Error) => {
                if (!signal.aborted) {
                    helperSrc.writeLog("Document.ts - apiToPdf() - catch()", error.message);
                }

                return { state: "error", message: "Service not available." };
            });
    };

    private apiExtract = async (formData: FormData): Promise<modelHelperSrc.IactionOperation> => {
        return instance.sessionFileDataExtractor.api
            .post<modelHelperSrc.IapiResponse>("/api/extract", {}, formData)
            .then((resultApi) => {
                const data = resultApi.data;

                if (data.response.state !== "ok") {
                    helperSrc.writeLog("Document.ts - apiExtract() - Error", data.response.message as string);
                }

                return data.response;
            })
            .catch((error: Error) => {
                helperSrc.writeLog("Document.ts - apiExtract() - catch()", error.message);

                return { state: "error", message: "Service not available." };
            });
    };

    private apiExtractCheck = async (uniqueId: string): Promise<modelHelperSrc.IactionOperation> => {
        return instance.sessionFileDataExtractor.api
            .post<modelHelperSrc.IapiResponse>(
                "/api/extract-check",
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
                helperSrc.writeLog("Document.ts - apiExtractCheck() - catch()", error.message);

                return { state: "error", message: "Service not available." };
            });
    };

    private apiExtractCancel = async (uniqueId: string): Promise<modelHelperSrc.IactionOperation> => {
        return instance.sessionFileDataExtractor.api
            .post<modelHelperSrc.IapiResponse>(
                "/api/extract-cancel",
                {
                    headers: {
                        "Content-Type": "application/json"
                    }
                },
                { uniqueId }
            )
            .then((resultApi) => {
                const data = resultApi.data;

                if (data.response.state !== "ok") {
                    helperSrc.writeLog("Document.ts - apiExtractCancel() - Error", data.response.message as string);
                }

                return data.response;
            })
            .catch((error: Error) => {
                helperSrc.writeLog("Document.ts - apiExtractCancel() - catch()", error.message);

                return { state: "error", message: "Service not available." };
            });
    };

    private apiExtractResult = async (uniqueId: string, signal: AbortSignal): Promise<modelHelperSrc.IactionOperation> => {
        let resultExtractCheck = await this.apiExtractCheck(uniqueId);

        while (resultExtractCheck.state === "queued" || resultExtractCheck.state === "running") {
            if (signal.aborted) {
                await this.apiExtractCancel(uniqueId);

                return { state: "ko", message: "Upload cancelled." };
            }

            await new Promise((resolve) => setTimeout(resolve, 3 * 1000));

            resultExtractCheck = await this.apiExtractCheck(uniqueId);
        }

        if (resultExtractCheck.state !== "ok") {
            helperSrc.writeLog("Document.ts - apiExtractResult() - Error", resultExtractCheck.message as string);
        }

        return resultExtractCheck;
    };

    constructor() {}

    execute = async (
        fileDetail: modelHelperSrc.IfileDetail,
        pathCurrent: string,
        signal: AbortSignal,
        mcpSessionId: string
    ): Promise<modelHelperSrc.IactionOperation> => {
        const fileReadStream = await helperSrc.fileReadStream(`${pathCurrent}${fileDetail.name}`);

        if (!Buffer.isBuffer(fileReadStream)) {
            helperSrc.writeLog("Document.ts - execute() - fileReadStream()", fileReadStream.toString());

            return { state: "ko", message: "The file was not found in the workspace, check the name and try again." };
        }

        const buffer = Buffer.from(fileReadStream);
        const blob = new Blob([buffer], { type: fileDetail.mimeType });

        if (signal.aborted) {
            return { state: "ko", message: "Upload cancelled." };
        }

        if (fileDetail.category === "document" && fileDetail.extension !== "pdf") {
            const formDataFileConverter = new FormData();
            formDataFileConverter.append("file", blob, fileDetail.name);

            const resultToPdf = await instance.sessionFileConverter.execute(() => this.apiToPdf(signal, formDataFileConverter));

            if (signal.aborted) {
                return { state: "ko", message: "Upload cancelled." };
            }

            if (resultToPdf.state !== "ok") {
                return resultToPdf;
            }

            const fileWriteStream = await helperSrc.fileWriteStream(`${pathCurrent}converted.pdf`, Buffer.from(resultToPdf.data as string, "base64"));

            if (typeof fileWriteStream !== "boolean") {
                helperSrc.writeLog("Document.ts - execute() - fileWriteStream()", fileWriteStream.toString());
            }
        }

        const formDataFileDataExtractor = new FormData();
        formDataFileDataExtractor.append("file", blob, fileDetail.name);
        formDataFileDataExtractor.append("owner", mcpSessionId);

        let resultExtract = await instance.sessionFileDataExtractor.execute(() => this.apiExtract(formDataFileDataExtractor));

        if (resultExtract.state === "ok") {
            resultExtract = await this.apiExtractResult(resultExtract.data as string, signal);
        }

        if (signal.aborted) {
            return { state: "ko", message: "Upload cancelled." };
        }

        if (resultExtract.state !== "ok") {
            return resultExtract;
        }

        const fileWriteStreamResult = await helperSrc.fileWriteStream(`${pathCurrent}result.md`, Buffer.from(resultExtract.data as string));

        if (typeof fileWriteStreamResult !== "boolean") {
            helperSrc.writeLog("Document.ts - execute() - fileWriteStream()", fileWriteStreamResult.toString());

            return { state: "error", message: "Service not available." };
        }

        return { state: "ok", message: "" };
    };
}
