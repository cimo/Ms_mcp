import Fs from "fs";
import Path from "path";
import Express, { Request, Response } from "express";
import { RateLimitRequestHandler } from "express-rate-limit";
import Pg from "pg";
import { Ca } from "@cimo/authentication/dist/src/Main.js";

// Source
import * as helperSrc from "../HelperSrc.js";
import * as database from "../Database.js";
import * as instance from "../Instance.js";
import * as modelHelperSrc from "../model/HelperSrc.js";
import * as modelServer from "../model/Server.js";
import * as modelWorkspace from "../model/Workspace.js";
import ControllerUpload from "./Upload.js";
import * as graphifyProcess from "../tool/graphify/Process.js";

export default class Workspace {
    // Variable
    private app: Express.Express;
    private limiter: RateLimitRequestHandler;
    private sessionObject: Record<string, modelServer.Isession>;
    private controllerUpload: ControllerUpload;
    private pathProcessList: string[];
    private pathLockList: string[];
    private pathActionList: string[];
    private messageLock: string;
    private messageServiceNotAvailable: string;
    private messageUploadCancelled: string;
    private messageHeaderInvalid: string;
    private messagePathInvalid: string;
    private messageReadFailed: string;
    private messageDeleteFailed: string;
    private messageNameExists: string;
    private messageRenameFailed: string;
    private messageUpdateFailed: string;
    private messageMoveFailed: string;

    // Method
    private lockCheck = (pathList: string[], pathLockList: string[]): boolean => {
        for (let a = 0; a < pathList.length; a++) {
            for (let b = 0; b < pathLockList.length; b++) {
                if (pathLockList[b].startsWith(pathList[a]) || pathList[a].startsWith(pathLockList[b])) {
                    return true;
                }
            }
        }

        return false;
    };

    private lockRemove = (pathList: string[], pathLockList: string[]): void => {
        for (let a = 0; a < pathList.length; a++) {
            const indexPathLock = pathLockList.indexOf(pathList[a]);

            if (indexPathLock !== -1) {
                pathLockList.splice(indexPathLock, 1);
            }
        }
    };

    private checkField = (name: string | null, documentType: string | null, tag: string | null, note: string | null): string[] => {
        const resultList: string[] = [];

        if (name !== null && !/^[A-Za-z0-9_]+$/.test(name)) {
            resultList.push("Name: Can only contain uppercase, lowercase, number and underscore.");
        }

        if (documentType !== null && !/^[A-Za-z0-9_ ]+$/.test(documentType)) {
            resultList.push("Document type: Can only contain letter, number, underscore and space.");
        }

        if (tag !== null && !/^[A-Za-z0-9_ ]+$/.test(tag)) {
            resultList.push("Tag: Can only contain letter, number, underscore and space.");
        }

        if (note !== null && !/^[A-Za-z0-9_,. ]+$/.test(note)) {
            resultList.push("Note: Can only contain letter, number, underscore, comma, dot and space.");
        }

        return resultList;
    };

    private tableInsert = async (
        mcpSessionId: string,
        name: string,
        documentType: string | null,
        tag: string | null,
        note: string | null
    ): Promise<boolean> => {
        let isResult = false;

        if (mcpSessionId !== "") {
            isResult = await database.pool
                .query(
                    `INSERT INTO "${mcpSessionId}_workspace" (name, document_type, tag, note, delete) SELECT $1::text, $2::text, $3::text, $4::text, false WHERE NOT EXISTS (SELECT 1 FROM "${mcpSessionId}_workspace" WHERE name = $1::text AND NOT delete);`,
                    [name, documentType, tag, note]
                )
                .then(() => {
                    return true;
                })
                .catch((error: Error) => {
                    helperSrc.writeLog("Workspace.ts - tableInsert() - catch()", error.message);

                    return false;
                });
        }

        return isResult;
    };

    private tableUpdate = async (
        mcpSessionId: string,
        id: number,
        documentType: string | null,
        tag: string | null,
        note: string | null
    ): Promise<boolean> => {
        let isResult = false;

        if (mcpSessionId !== "") {
            isResult = await database.pool
                .query(
                    `UPDATE "${mcpSessionId}_workspace" SET document_type = COALESCE($1, document_type), tag = COALESCE($2, tag), note = COALESCE($3, note) WHERE id = $4;`,
                    [documentType, tag, note, id]
                )
                .then(() => {
                    return true;
                })
                .catch((error: Error) => {
                    helperSrc.writeLog("Workspace.ts - tableUpdate() - catch()", error.message);

                    return false;
                });
        }

        return isResult;
    };

    private tableUpdateName = async (mcpSessionId: string, id: number, fileNameNew: string, fileName: string): Promise<boolean> => {
        let isResult = false;

        if (mcpSessionId !== "") {
            isResult = await database.pool
                .query(
                    `UPDATE "${mcpSessionId}_workspace" SET name = CASE WHEN id = $1 THEN $2 ELSE name END, delete = id <> $1 WHERE name = $3 AND NOT delete;`,
                    [id, fileNameNew, fileName]
                )
                .then(() => {
                    return true;
                })
                .catch((error: Error) => {
                    helperSrc.writeLog("Workspace.ts - tableUpdateName() - catch()", error.message);

                    return false;
                });
        }

        return isResult;
    };

    private tableSelect = (mcpSessionId: string, name: string): Promise<modelWorkspace.Idata | null> => {
        return database.pool
            .query(`SELECT id, name, document_type, tag, note FROM "${mcpSessionId}_workspace" WHERE name = $1 AND NOT delete;`, [name])
            .then((queryResult: Pg.QueryResult<modelWorkspace.IdatabaseQuery>) => {
                const resultObject = {} as modelWorkspace.Idata;

                if (queryResult.rows.length > 0) {
                    const queryRow = queryResult.rows[0];

                    resultObject.id = queryRow.id;
                    resultObject.name = queryRow.name;
                    resultObject.documentType = queryRow.document_type;
                    resultObject.tag = queryRow.tag;
                    resultObject.note = queryRow.note;
                }

                return resultObject;
            })
            .catch((error: Error) => {
                helperSrc.writeLog("Workspace.ts - tableSelect() - catch()", error.message);

                return null;
            });
    };

    private tableDelete = async (mcpSessionId: string, name: string): Promise<boolean> => {
        let isResult = false;

        if (mcpSessionId !== "") {
            isResult = await database.pool
                .query(`UPDATE "${mcpSessionId}_workspace" SET delete = true WHERE name = $1 AND NOT delete;`, [name])
                .then(() => {
                    return true;
                })
                .catch((error: Error) => {
                    helperSrc.writeLog("Workspace.ts - tableDelete() - catch()", error.message);

                    return false;
                });
        }

        return isResult;
    };

    private tableRename = async (mcpSessionId: string, fileName: string, fileNameNew: string, isCopy: boolean): Promise<boolean> => {
        let isResult = false;

        const fileData = await this.tableSelect(mcpSessionId, fileName);

        if (fileData && fileData.id) {
            const fileDataNew = await this.tableSelect(mcpSessionId, fileNameNew);

            if (isCopy) {
                isResult = await this.tableInsert(mcpSessionId, fileNameNew, fileData.documentType, fileData.tag, fileData.note);
            } else if (fileDataNew && fileDataNew.id) {
                isResult = await this.tableDelete(mcpSessionId, fileName);
            } else {
                isResult = await this.tableUpdateName(mcpSessionId, fileData.id, fileNameNew, fileName);
            }
        }

        return isResult;
    };

    private pathCopyList = async (pathWorkspace: string, pathFileList: string[], pathCurrent: string): Promise<string[]> => {
        const resultList: string[] = [];

        const pathWorkspaceFileList = await helperSrc.findPathFileRecursive(pathWorkspace, "*");

        const fileNameList: string[] = [];

        for (let a = 0; a < pathFileList.length; a++) {
            fileNameList.push(Path.basename(pathFileList[a]));
        }

        for (let a = 0; a < pathWorkspaceFileList.length; a++) {
            const fileDetail = await helperSrc.fileDetail(Path.basename(pathWorkspaceFileList[a]));

            if (
                !pathWorkspaceFileList[a].startsWith(Path.normalize(pathCurrent)) &&
                fileNameList.includes(fileDetail.name) &&
                Path.basename(Path.dirname(pathWorkspaceFileList[a])) === fileDetail.baseName
            ) {
                resultList.push(pathWorkspaceFileList[a]);
            }
        }

        return resultList;
    };

    private pathItemList = async (path: string): Promise<string[]> => {
        const resultList: string[] = [];

        const pathFileList = await helperSrc.readAllLevelPathFileRecursive(path);

        for (let a = 0; a < pathFileList.length; a++) {
            const fileDetail = await helperSrc.fileDetail(Path.basename(pathFileList[a]));

            if (Path.basename(Path.dirname(pathFileList[a])) === fileDetail.baseName) {
                resultList.push(pathFileList[a]);
            }
        }

        return resultList;
    };

    private markDelete = async (pathFileList: string[], fileNameList: string[]): Promise<void> => {
        for (let a = 0; a < pathFileList.length; a++) {
            if (fileNameList.includes(Path.basename(pathFileList[a]))) {
                await helperSrc.fileOrFolderDelete(`${Path.dirname(pathFileList[a])}/.graphify_done`);
            }
        }
    };

    private graphifyDelete = async (fileNameList: string[], mcpSessionId: string, pathFileList: string[]): Promise<boolean> => {
        const fileNameDeleteList: string[] = [];

        let isResult = true;

        for (let a = 0; a < fileNameList.length; a++) {
            const databaseDelete = await graphifyProcess.databaseDelete(mcpSessionId, fileNameList[a]);

            if (databaseDelete === "ok" || databaseDelete === "unknown") {
                fileNameDeleteList.push(fileNameList[a]);
            }

            if (databaseDelete !== "ok") {
                isResult = false;

                break;
            }
        }

        await this.markDelete(pathFileList, fileNameDeleteList);

        return isResult;
    };

    private apiToPdf = async (signal: AbortSignal, formData: FormData): Promise<modelHelperSrc.IactionOperation> => {
        return instance.sessionFileConverter.api
            .post<modelHelperSrc.IapiResponse>("/api/toPdf", { signal }, formData)
            .then((resultApi) => {
                const data = resultApi.data;

                if (data.response.state !== "ok") {
                    helperSrc.writeLog("Workspace.ts - apiToPdf() - Error", data.response.message as string);
                }

                return data.response;
            })
            .catch((error: Error) => {
                if (!signal.aborted) {
                    helperSrc.writeLog("Workspace.ts - apiToPdf() - catch()", error.message);
                }

                return { state: "error", message: this.messageServiceNotAvailable };
            });
    };

    private apiExtract = async (formData: FormData): Promise<modelHelperSrc.IactionOperation> => {
        return instance.sessionFileDataExtractor.api
            .post<modelHelperSrc.IapiResponse>("/api/extract", {}, formData)
            .then((resultApi) => {
                const data = resultApi.data;

                if (data.response.state !== "ok") {
                    helperSrc.writeLog("Workspace.ts - apiExtract() - Error", data.response.message as string);
                }

                return data.response;
            })
            .catch((error: Error) => {
                helperSrc.writeLog("Workspace.ts - apiExtract() - catch()", error.message);

                return { state: "error", message: this.messageServiceNotAvailable };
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
                helperSrc.writeLog("Workspace.ts - apiExtractCheck() - catch()", error.message);

                return { state: "error", message: this.messageServiceNotAvailable };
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
                    helperSrc.writeLog("Workspace.ts - apiExtractCancel() - Error", data.response.message as string);
                }

                return data.response;
            })
            .catch((error: Error) => {
                helperSrc.writeLog("Workspace.ts - apiExtractCancel() - catch()", error.message);

                return { state: "error", message: this.messageServiceNotAvailable };
            });
    };

    private apiExtractResult = async (uniqueId: string, signal: AbortSignal): Promise<modelHelperSrc.IactionOperation> => {
        let resultExtractCheck = await this.apiExtractCheck(uniqueId);

        while (resultExtractCheck.state === "queued" || resultExtractCheck.state === "running") {
            if (signal.aborted) {
                await this.apiExtractCancel(uniqueId);

                return { state: "ko", message: this.messageUploadCancelled };
            }

            await new Promise((resolve) => setTimeout(resolve, 3 * 1000));

            resultExtractCheck = await this.apiExtractCheck(uniqueId);
        }

        if (resultExtractCheck.state !== "ok") {
            helperSrc.writeLog("Workspace.ts - apiExtractResult() - Error", resultExtractCheck.message as string);
        }

        return resultExtractCheck;
    };

    private extract = async (
        fileDetail: modelHelperSrc.IfileDetail,
        pathCurrent: string,
        signal: AbortSignal,
        mcpSessionId: string
    ): Promise<modelHelperSrc.IactionOperation> => {
        const fileReadStream = await helperSrc.fileReadStream(`${pathCurrent}${fileDetail.name}`);

        if (!Buffer.isBuffer(fileReadStream)) {
            helperSrc.writeLog("Workspace.ts - extract() - fileReadStream()", fileReadStream.toString());

            return { state: "ko", message: "The file was not found in the workspace, check the name and try again." };
        }

        const buffer = Buffer.from(fileReadStream);
        const blob = new Blob([buffer], { type: fileDetail.mimeType });

        if (signal.aborted) {
            return { state: "ko", message: this.messageUploadCancelled };
        }

        if (fileDetail.category === "document" && fileDetail.extension !== "pdf") {
            const formDataFileConverter = new FormData();
            formDataFileConverter.append("file", blob, fileDetail.name);

            const resultToPdf = await instance.sessionFileConverter.execute(() => this.apiToPdf(signal, formDataFileConverter));

            if (signal.aborted) {
                return { state: "ko", message: this.messageUploadCancelled };
            }

            if (resultToPdf.state !== "ok") {
                return resultToPdf;
            }

            const fileWriteStream = await helperSrc.fileWriteStream(`${pathCurrent}converted.pdf`, Buffer.from(resultToPdf.data as string, "base64"));

            if (typeof fileWriteStream !== "boolean") {
                helperSrc.writeLog("Workspace.ts - extract() - fileWriteStream()", fileWriteStream.toString());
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
            return { state: "ko", message: this.messageUploadCancelled };
        }

        if (resultExtract.state !== "ok") {
            return resultExtract;
        }

        const fileWriteStreamResult = await helperSrc.fileWriteStream(`${pathCurrent}result.md`, Buffer.from(resultExtract.data as string));

        if (typeof fileWriteStreamResult !== "boolean") {
            helperSrc.writeLog("Workspace.ts - extract() - fileWriteStream()", fileWriteStreamResult.toString());

            return { state: "error", message: this.messageServiceNotAvailable };
        }

        return { state: "ok", message: "" };
    };

    constructor(app: Express.Express, limiter: RateLimitRequestHandler, sessionObject: Record<string, modelServer.Isession>) {
        this.app = app;
        this.limiter = limiter;
        this.sessionObject = sessionObject;
        this.controllerUpload = new ControllerUpload();
        this.pathProcessList = [];
        this.pathLockList = [];
        this.pathActionList = [];
        this.messageLock = "The item is in process, try again later.";
        this.messageServiceNotAvailable = "Service not available.";
        this.messageUploadCancelled = "Upload cancelled.";
        this.messageHeaderInvalid = "Missing or invalid header.";
        this.messagePathInvalid = "Invalid path.";
        this.messageReadFailed = "Failed to read.";
        this.messageDeleteFailed = "Failed to delete.";
        this.messageNameExists = "Name already exists.";
        this.messageRenameFailed = "Failed to rename.";
        this.messageUpdateFailed = "Failed to update.";
        this.messageMoveFailed = "Failed to move.";
    }

    tableCreate = async (mcpSessionId: string): Promise<boolean> => {
        let isResult = false;

        if (mcpSessionId !== "") {
            isResult = await database.pool
                .query(
                    `CREATE TABLE IF NOT EXISTS "${mcpSessionId}_workspace" (id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, name TEXT NOT NULL, document_type TEXT, tag TEXT, note TEXT, delete BOOLEAN NOT NULL);`
                )
                .then(() => {
                    return true;
                })
                .catch((error: Error) => {
                    helperSrc.writeLog("Workspace.ts - tableCreate() - catch()", error.message);

                    return false;
                });
        }

        return isResult;
    };

    api = (): void => {
        this.app.post(
            "/api/workspace-upload",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];
                const fileNameEncode = request.headers["filenameencode"];
                const folderJoinHeader = request.headers["folderjoin"];
                const folderJoin = typeof folderJoinHeader === "string" ? helperSrc.trailingSlashDelete(folderJoinHeader) : folderJoinHeader;

                let pathWorkspace = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`;

                const fileNameDecode =
                    typeof fileNameEncode === "string" && helperSrc.checkUriComponent(fileNameEncode) ? decodeURIComponent(fileNameEncode) : "";
                const fileDetail = await helperSrc.fileDetail(fileNameDecode);

                const pathFile = folderJoin ? `${folderJoin}/${fileDetail.name}` : fileDetail.name;

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-upload) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid, data: pathFile }, response, 500);
                } else if (fileNameDecode === "") {
                    helperSrc.responseBody({ state: "ko", message: "Invalid file name.", data: pathFile }, response, 200);
                } else if (typeof folderJoin === "string" && !helperSrc.checkPath(pathWorkspace, folderJoin)) {
                    helperSrc.responseBody({ state: "ko", message: this.messagePathInvalid, data: pathFile }, response, 200);
                } else {
                    if (folderJoin) {
                        pathWorkspace = `${pathWorkspace}${folderJoin}/`;
                    }

                    const pathActionList = [Path.join(pathWorkspace, fileDetail.baseName, "/")];

                    if (this.lockCheck(pathActionList, [...this.pathLockList, ...this.pathActionList])) {
                        helperSrc.responseBody({ state: "ko", message: this.messageLock, data: pathFile }, response, 200);

                        return;
                    }

                    this.pathActionList.push(...pathActionList);

                    const abortController = new AbortController();

                    response.on("close", () => {
                        if (!response.writableFinished) {
                            abortController.abort();
                        }
                    });

                    this.controllerUpload
                        .execute(request, true, true, pathWorkspace)
                        .then(async (resultControllerUpload) => {
                            if (resultControllerUpload.message !== "") {
                                helperSrc.responseBody({ state: "ko", message: resultControllerUpload.message, data: pathFile }, response, 200);
                            } else {
                                let resultExtract: modelHelperSrc.IactionOperation = { state: "ok", message: "" };

                                const pathItem = `${pathWorkspace}${fileDetail.baseName}/`;

                                if (fileDetail.category === "document" || fileDetail.category === "image") {
                                    this.pathProcessList.push(pathItem);

                                    resultExtract = await this.extract(fileDetail, pathItem, abortController.signal, mcpSessionId);
                                }

                                if (resultExtract.state !== "ok") {
                                    const fileOrFolderDelete = await helperSrc.fileOrFolderDelete(`${pathWorkspace}${fileDetail.baseName}`);

                                    if (typeof fileOrFolderDelete !== "boolean") {
                                        helperSrc.writeLog(
                                            "Workspace.ts - api() - post(/api/workspace-upload) - fileOrFolderDelete()",
                                            fileOrFolderDelete.toString()
                                        );
                                    }

                                    helperSrc.responseBody(
                                        { state: "ko", message: resultExtract.message, data: pathFile },
                                        response,
                                        resultExtract.state === "error" ? 500 : 200
                                    );
                                } else {
                                    const isTableInsert = await this.tableInsert(mcpSessionId, fileDetail.name, null, null, null);

                                    if (!isTableInsert) {
                                        helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-upload) - tableInsert()", "Failed to insert.");

                                        const fileOrFolderDelete = await helperSrc.fileOrFolderDelete(pathItem);

                                        if (typeof fileOrFolderDelete !== "boolean") {
                                            helperSrc.writeLog(
                                                "Workspace.ts - api() - post(/api/workspace-upload) - tableInsert() - fileOrFolderDelete()",
                                                fileOrFolderDelete.toString()
                                            );
                                        }

                                        helperSrc.responseBody({ state: "ko", message: "Failed to insert.", data: pathFile }, response, 500);
                                    } else {
                                        helperSrc.responseBody({ state: "ok", message: "", data: pathFile }, response, 200);
                                    }
                                }

                                const indexPathProcess = this.pathProcessList.indexOf(pathItem);

                                if (indexPathProcess !== -1) {
                                    this.pathProcessList.splice(indexPathProcess, 1);
                                }
                            }
                        })
                        .catch((error: Error) => {
                            helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-upload) - execute() - catch()", error.message);

                            helperSrc.responseBody({ state: "ko", message: "Failed to upload.", data: pathFile }, response, 500);
                        })
                        .finally(() => {
                            this.lockRemove(pathActionList, this.pathActionList);
                        });
                }
            }
        );

        this.app.post(
            "/api/workspace-retrieve",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];
                const body = request.body as modelWorkspace.IapiBody;

                const folderJoin = body.folderJoin ? helperSrc.trailingSlashDelete(body.folderJoin) : body.folderJoin;

                const pathWorkspace = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`;

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-retrieve) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else if (folderJoin && !helperSrc.checkPath(pathWorkspace, folderJoin)) {
                    helperSrc.responseBody({ state: "ko", message: this.messagePathInvalid }, response, 200);
                } else {
                    const detailList = await helperSrc.retrieveWorkspaceItem(mcpSessionId, "*", folderJoin);

                    const pathRetrieve = folderJoin ? `${pathWorkspace}${folderJoin}/` : pathWorkspace;

                    const detailVisibleList: modelHelperSrc.IfileDetail[] = [];

                    for (let a = 0; a < detailList.length; a++) {
                        if (!this.pathProcessList.includes(`${pathRetrieve}${detailList[a].baseName}/`)) {
                            detailVisibleList.push(detailList[a]);
                        }
                    }

                    helperSrc.responseBody({ state: "ok", message: "", data: detailVisibleList }, response, 200);
                }
            }
        );

        this.app.post(
            "/api/workspace-read",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];
                const body = request.body as modelWorkspace.IapiReadBody;

                const fileName = body.fileName;
                const fileDetail = await helperSrc.fileDetail(fileName);

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-read) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else {
                    const pathDirname = await helperSrc.findPathDirnameRecursive(
                        `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`,
                        fileDetail.name
                    );

                    if (pathDirname === "") {
                        helperSrc.responseBody({ state: "ko", message: "File not found." }, response, 200);

                        return;
                    }

                    let inputExtension = "";
                    let inputFileName = "";

                    if (fileDetail.category === "document") {
                        if (fileDetail.extension === "pdf") {
                            inputExtension = fileDetail.extension;
                            inputFileName = fileDetail.name;
                        } else {
                            inputExtension = "pdf";
                            inputFileName = `converted.${inputExtension}`;
                        }
                    } else if (fileDetail.category === "image") {
                        inputExtension = fileDetail.extension;
                        inputFileName = fileDetail.name;
                    }

                    if (inputFileName === "") {
                        helperSrc.responseBody({ state: "ko", message: "File type not supported." }, response, 200);

                        return;
                    }

                    helperSrc.fileReadStream(`${pathDirname}${inputFileName}`).then((resultFileReadStream) => {
                        if (!Buffer.isBuffer(resultFileReadStream)) {
                            helperSrc.writeLog(
                                "Workspace.ts - api() - post(/api/workspace-read) - fileReadStream()",
                                resultFileReadStream.toString()
                            );

                            helperSrc.responseBody({ state: "ko", message: this.messageReadFailed }, response, 500);
                        } else {
                            helperSrc.responseBody({ state: "ok", message: "", data: resultFileReadStream.toString("base64") }, response, 200);
                        }
                    });
                }
            }
        );

        this.app.post(
            "/api/workspace-delete",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];
                const body = request.body as modelWorkspace.IapiDeleteBody;

                const pathList = body.pathList;

                const pathWorkspace = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`;

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-delete) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else {
                    for (let a = 0; a < pathList.length; a++) {
                        const itemDetail = await helperSrc.fileDetail(pathList[a]);

                        const pathTarget = itemDetail.baseName ? Path.dirname(pathList[a]) : pathList[a];

                        if (!helperSrc.checkPathChild(pathWorkspace, pathTarget)) {
                            helperSrc.responseBody({ state: "ko", message: this.messagePathInvalid }, response, 200);

                            return;
                        }

                        if (this.lockCheck([Path.join(pathWorkspace, pathTarget, "/")], [...this.pathLockList, ...this.pathActionList])) {
                            helperSrc.responseBody({ state: "ko", message: this.messageLock }, response, 200);

                            return;
                        }
                    }

                    const pathListSlice = pathList.slice();

                    for (const path of pathListSlice) {
                        const itemDetail = await helperSrc.fileDetail(path);

                        if (!itemDetail.baseName) {
                            for (let a = pathList.length - 1; a >= 0; a--) {
                                if (pathList[a] !== path && pathList[a].startsWith(path)) {
                                    pathList.splice(a, 1);
                                }
                            }
                        }
                    }

                    for (const path of pathList) {
                        const itemDetail = await helperSrc.fileDetail(path);

                        const pathCurrent = itemDetail.baseName ? `${pathWorkspace}${Path.dirname(path)}/` : `${pathWorkspace}${path}`;

                        const pathFileList: string[] = [];

                        if (itemDetail.baseName) {
                            if (await helperSrc.fileOrFolderExists(pathCurrent)) {
                                pathFileList.push(`${pathWorkspace}${path}`);
                            }
                        } else {
                            const pathRelativeList = await this.pathItemList(pathCurrent);

                            for (let a = 0; a < pathRelativeList.length; a++) {
                                pathFileList.push(`${pathCurrent}${pathRelativeList[a]}`);
                            }
                        }

                        const pathCopyList = await this.pathCopyList(pathWorkspace, pathFileList, pathCurrent);

                        const fileNameList: string[] = [];

                        for (let a = 0; a < pathFileList.length; a++) {
                            const fileName = Path.basename(pathFileList[a]);

                            if (!fileNameList.includes(fileName)) {
                                fileNameList.push(fileName);
                            }
                        }

                        const pathActionList = [Path.join(pathCurrent, "/")];

                        for (let a = 0; a < pathCopyList.length; a++) {
                            pathActionList.push(Path.join(Path.dirname(pathCopyList[a]), "/"));
                        }

                        for (let a = 0; a < fileNameList.length; a++) {
                            pathActionList.push(Path.join(mcpSessionId, fileNameList[a], "/"));
                        }

                        if (this.lockCheck(pathActionList, [...this.pathLockList, ...this.pathActionList])) {
                            helperSrc.responseBody({ state: "ko", message: this.messageLock }, response, 200);

                            return;
                        }

                        this.pathActionList.push(...pathActionList);

                        if (!(await this.graphifyDelete(fileNameList, mcpSessionId, [...pathFileList, ...pathCopyList]))) {
                            helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-delete) - graphifyDelete()", "Failed to delete.");

                            this.lockRemove(pathActionList, this.pathActionList);

                            helperSrc.responseBody({ state: "ko", message: this.messageDeleteFailed }, response, 500);

                            return;
                        }

                        const fileOrFolderDelete = await helperSrc.fileOrFolderDelete(pathCurrent);

                        if (typeof fileOrFolderDelete !== "boolean") {
                            helperSrc.writeLog(
                                "Workspace.ts - api() - post(/api/workspace-delete) - fileOrFolderDelete()",
                                fileOrFolderDelete.toString()
                            );

                            this.lockRemove(pathActionList, this.pathActionList);

                            helperSrc.responseBody({ state: "ko", message: this.messageDeleteFailed }, response, 500);

                            return;
                        } else {
                            const pathCopyLastList = await this.pathCopyList(pathWorkspace, pathFileList, pathCurrent);

                            const fileNameCopyList: string[] = [];

                            for (let a = 0; a < pathCopyLastList.length; a++) {
                                fileNameCopyList.push(Path.basename(pathCopyLastList[a]));
                            }

                            for (let a = 0; a < fileNameList.length; a++) {
                                if (!fileNameCopyList.includes(fileNameList[a])) {
                                    await this.tableDelete(mcpSessionId, fileNameList[a]);
                                }
                            }
                        }

                        this.lockRemove(pathActionList, this.pathActionList);
                    }

                    helperSrc.responseBody({ state: "ok", message: "" }, response, 200);
                }
            }
        );

        this.app.post(
            "/api/workspace-rename",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];
                const body = request.body as modelWorkspace.IapiRenameBody;

                const pathItem = body.pathItem;
                const name = body.name;

                const pathWorkspace = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`;

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-rename) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else {
                    const fileDetailOld = await helperSrc.fileDetail(pathItem);
                    const nameOld = fileDetailOld.baseName ? fileDetailOld.baseName : Path.basename(pathItem);

                    let pathNew = "";

                    if (fileDetailOld.baseName) {
                        pathNew = Path.join(Path.dirname(Path.dirname(pathItem)), name, `${name}.${fileDetailOld.extension}`);
                    } else {
                        pathNew = Path.join(Path.dirname(pathItem), name);
                    }

                    if (name === "" || nameOld === name) {
                        helperSrc.responseBody({ state: "ok", message: "" }, response, 200);

                        return;
                    }

                    const pathTargetOld = fileDetailOld.baseName ? Path.dirname(pathItem) : pathItem;
                    const pathTargetNew = fileDetailOld.baseName ? Path.dirname(pathNew) : pathNew;

                    if (!helperSrc.checkPathChild(pathWorkspace, pathTargetOld) || !helperSrc.checkPathChild(pathWorkspace, pathTargetNew)) {
                        helperSrc.responseBody({ state: "ko", message: this.messagePathInvalid }, response, 200);

                        return;
                    }

                    const errorMessageList = this.checkField(name, null, null, null);

                    if (await helperSrc.fileOrFolderExists(`${pathWorkspace}${pathTargetNew}`)) {
                        errorMessageList.push(this.messageNameExists);
                    }

                    const pathFileOld = `${pathWorkspace}${pathItem}`;

                    let pathCopyList: string[] = [];

                    if (fileDetailOld.baseName && (await helperSrc.fileOrFolderExists(pathFileOld))) {
                        pathCopyList = await this.pathCopyList(pathWorkspace, [pathFileOld], `${Path.dirname(pathFileOld)}/`);
                    }

                    const pathActionList = [Path.join(pathWorkspace, pathTargetOld, "/"), Path.join(pathWorkspace, pathTargetNew, "/")];

                    for (let a = 0; a < pathCopyList.length; a++) {
                        pathActionList.push(Path.join(Path.dirname(pathCopyList[a]), "/"));
                    }

                    if (fileDetailOld.baseName) {
                        pathActionList.push(
                            Path.join(mcpSessionId, fileDetailOld.name, "/"),
                            Path.join(mcpSessionId, `${name}.${fileDetailOld.extension}`, "/")
                        );
                    }

                    if (this.lockCheck(pathActionList, [...this.pathLockList, ...this.pathActionList])) {
                        errorMessageList.push(this.messageLock);
                    }

                    if (errorMessageList.length > 0) {
                        helperSrc.responseBody({ state: "ko", message: errorMessageList }, response, 200);
                    } else {
                        this.pathActionList.push(...pathActionList);

                        const isCopy = pathCopyList.length > 0;

                        if (isCopy && !(await this.graphifyDelete([fileDetailOld.name], mcpSessionId, [pathFileOld, ...pathCopyList]))) {
                            helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-rename) - graphifyDelete()", "Failed to rename.");

                            this.lockRemove(pathActionList, this.pathActionList);

                            helperSrc.responseBody({ state: "ko", message: this.messageRenameFailed }, response, 500);

                            return;
                        }

                        let fileOrFolderRename: boolean | NodeJS.ErrnoException = false;

                        if (fileDetailOld.baseName) {
                            fileOrFolderRename = await helperSrc.fileOrFolderRename(
                                `${pathWorkspace}${Path.dirname(pathItem)}/`,
                                `${pathWorkspace}${Path.dirname(pathNew)}/`,
                                fileDetailOld.name,
                                `${name}.${fileDetailOld.extension}`
                            );
                        } else {
                            fileOrFolderRename = await helperSrc.fileOrFolderRename(`${pathWorkspace}${pathItem}`, `${pathWorkspace}${pathNew}`);
                        }

                        let graphifyTableUpdate = "missing";

                        if (typeof fileOrFolderRename === "boolean" && fileDetailOld.baseName && !isCopy) {
                            graphifyTableUpdate = await graphifyProcess.databaseRename(
                                mcpSessionId,
                                `${name}.${fileDetailOld.extension}`,
                                fileDetailOld.name
                            );
                        }

                        if (graphifyTableUpdate === "updated") {
                            if (this.sessionObject[mcpSessionId]) {
                                await graphifyProcess.htmlGenerate(mcpSessionId);
                            }
                        }

                        const pathCopyLastList = fileDetailOld.baseName
                            ? await this.pathCopyList(pathWorkspace, [pathFileOld], `${Path.dirname(pathFileOld)}/`)
                            : [];
                        const isCopyLast = pathCopyLastList.length > 0;

                        if (typeof fileOrFolderRename !== "boolean") {
                            helperSrc.writeLog(
                                "Workspace.ts - api() - post(/api/workspace-rename) - fileOrFolderRename()",
                                fileOrFolderRename.toString()
                            );

                            helperSrc.responseBody({ state: "ko", message: this.messageRenameFailed }, response, 500);
                        } else if (graphifyTableUpdate === "error" || graphifyTableUpdate === "ko") {
                            helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-rename) - graphifyTableUpdate()", "Failed to rename.");

                            const fileOrFolderRenameUndo = await helperSrc.fileOrFolderRename(
                                `${pathWorkspace}${Path.dirname(pathNew)}/`,
                                `${pathWorkspace}${Path.dirname(pathItem)}/`,
                                `${name}.${fileDetailOld.extension}`,
                                fileDetailOld.name
                            );

                            if (typeof fileOrFolderRenameUndo !== "boolean") {
                                helperSrc.writeLog(
                                    "Workspace.ts - api() - post(/api/workspace-rename) - graphifyTableUpdate() - fileOrFolderRename()",
                                    fileOrFolderRenameUndo.toString()
                                );

                                await helperSrc.fileOrFolderDelete(`${pathWorkspace}${Path.dirname(pathNew)}/.graphify_done`);

                                await graphifyProcess.databaseDelete(mcpSessionId, fileDetailOld.name);

                                await this.tableRename(mcpSessionId, fileDetailOld.name, `${name}.${fileDetailOld.extension}`, isCopyLast);
                            }

                            helperSrc.responseBody(
                                { state: "ko", message: graphifyTableUpdate === "ko" ? this.messageNameExists : this.messageRenameFailed },
                                response,
                                graphifyTableUpdate === "ko" ? 200 : 500
                            );
                        } else if (!fileDetailOld.baseName) {
                            helperSrc.responseBody({ state: "ok", message: "" }, response, 200);
                        } else {
                            const isTableUpdate = await this.tableRename(
                                mcpSessionId,
                                fileDetailOld.name,
                                `${name}.${fileDetailOld.extension}`,
                                isCopyLast
                            );

                            if (!isTableUpdate) {
                                helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-rename) - tableUpdate()", "Failed to update.");

                                const fileOrFolderRenameUndo = await helperSrc.fileOrFolderRename(
                                    `${pathWorkspace}${Path.dirname(pathNew)}/`,
                                    `${pathWorkspace}${Path.dirname(pathItem)}/`,
                                    `${name}.${fileDetailOld.extension}`,
                                    fileDetailOld.name
                                );

                                if (typeof fileOrFolderRenameUndo !== "boolean") {
                                    helperSrc.writeLog(
                                        "Workspace.ts - api() - post(/api/workspace-rename) - tableUpdate() - fileOrFolderRename()",
                                        fileOrFolderRenameUndo.toString()
                                    );
                                } else if (graphifyTableUpdate === "updated") {
                                    const graphifyTableUpdateUndo = await graphifyProcess.databaseRename(
                                        mcpSessionId,
                                        fileDetailOld.name,
                                        `${name}.${fileDetailOld.extension}`
                                    );

                                    if (graphifyTableUpdateUndo !== "updated") {
                                        helperSrc.writeLog(
                                            "Workspace.ts - api() - post(/api/workspace-rename) - tableUpdate() - graphifyTableUpdate()",
                                            "Failed to rename."
                                        );

                                        await this.markDelete([pathFileOld], [fileDetailOld.name]);
                                    } else if (this.sessionObject[mcpSessionId]) {
                                        await graphifyProcess.htmlGenerate(mcpSessionId);
                                    }
                                }

                                helperSrc.responseBody({ state: "ko", message: this.messageUpdateFailed }, response, 500);
                            } else {
                                helperSrc.responseBody({ state: "ok", message: "" }, response, 200);
                            }
                        }

                        this.lockRemove(pathActionList, this.pathActionList);
                    }
                }
            }
        );

        this.app.post(
            "/api/workspace-folder-create",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];
                const body = request.body as modelWorkspace.IapiFolderCreateBody;

                const folderName = body.folderName;
                const folderJoin = body.folderJoin ? helperSrc.trailingSlashDelete(body.folderJoin) : body.folderJoin;

                let pathWorkspace = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`;

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-folder-create) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else if (folderJoin && !helperSrc.checkPath(pathWorkspace, folderJoin)) {
                    helperSrc.responseBody({ state: "ko", message: this.messagePathInvalid }, response, 200);
                } else {
                    if (folderJoin) {
                        pathWorkspace = `${pathWorkspace}${folderJoin}/`;
                    }

                    const pathTarget = `${pathWorkspace}${folderName}/`;

                    if (folderName === "") {
                        helperSrc.responseBody({ state: "ok", message: "" }, response, 200);

                        return;
                    }

                    const errorMessageList = this.checkField(folderName, null, null, null);

                    if (errorMessageList.length === 0 && (await helperSrc.fileOrFolderExists(pathTarget))) {
                        errorMessageList.push(this.messageNameExists);
                    }

                    if (errorMessageList.length > 0) {
                        helperSrc.responseBody({ state: "ko", message: errorMessageList }, response, 200);
                    } else {
                        Fs.mkdir(helperSrc.checkPathResolve(pathTarget), { recursive: false }, (error) => {
                            if (error) {
                                helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-folder-create) - Fs.mkdir()", error.toString());

                                helperSrc.responseBody({ state: "ko", message: "Failed to create." }, response, 500);

                                return;
                            }

                            helperSrc.responseBody({ state: "ok", message: "" }, response, 200);
                        });
                    }
                }
            }
        );

        this.app.post(
            "/api/workspace-folder-move",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];
                const body = request.body as modelWorkspace.IapiFolderMoveBody;

                const pathList = body.pathList;
                const folderJoinNormalize = body.folderJoin ? helperSrc.trailingSlashDelete(body.folderJoin) : "";
                const folderJoin = folderJoinNormalize ? `${folderJoinNormalize}/` : "";

                const pathWorkspace = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`;

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-folder-move) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else {
                    if (!helperSrc.checkPath(pathWorkspace, folderJoin)) {
                        helperSrc.responseBody({ state: "ko", message: this.messagePathInvalid }, response, 200);

                        return;
                    }

                    for (let a = 0; a < pathList.length; a++) {
                        const itemDetail = await helperSrc.fileDetail(pathList[a]);

                        const pathTarget = itemDetail.baseName ? Path.dirname(pathList[a]) : pathList[a];

                        if (!helperSrc.checkPathChild(pathWorkspace, pathTarget)) {
                            helperSrc.responseBody({ state: "ko", message: this.messagePathInvalid }, response, 200);

                            return;
                        }
                    }

                    const errorMessageList: string[] = [];

                    const targetFolder = Path.normalize(folderJoinNormalize || ".");

                    const pathListSlice = pathList.slice();

                    for (const path of pathListSlice) {
                        const itemDetail = await helperSrc.fileDetail(path);

                        const pathNormalize = Path.normalize(helperSrc.trailingSlashDelete(path));

                        const parentFolder = Path.dirname(itemDetail.baseName ? Path.dirname(pathNormalize) : pathNormalize);

                        const pathFolder = itemDetail.baseName ? `${Path.dirname(path)}/` : `${path}`;

                        if (parentFolder === targetFolder) {
                            errorMessageList.push(this.messageMoveFailed);

                            break;
                        } else if (await helperSrc.fileOrFolderExists(`${pathWorkspace}${folderJoin}${Path.basename(pathFolder)}/`)) {
                            errorMessageList.push(this.messageMoveFailed);

                            break;
                        } else if (!itemDetail.baseName) {
                            const pathRelative = Path.relative(path, folderJoin);

                            if (pathRelative === "" || (pathRelative !== ".." && !pathRelative.startsWith(`../`))) {
                                errorMessageList.push(this.messageMoveFailed);

                                break;
                            }

                            for (let a = pathList.length - 1; a >= 0; a--) {
                                if (pathList[a] !== path && pathList[a].startsWith(path)) {
                                    pathList.splice(a, 1);
                                }
                            }
                        }
                    }

                    if (errorMessageList.length > 0) {
                        helperSrc.responseBody({ state: "ko", message: errorMessageList }, response, 200);
                    } else {
                        const pathActionList: string[] = [];

                        for (const path of pathList) {
                            const itemDetail = await helperSrc.fileDetail(path);

                            const pathTarget = itemDetail.baseName ? Path.dirname(path) : path;

                            pathActionList.push(
                                Path.join(pathWorkspace, pathTarget, "/"),
                                Path.join(pathWorkspace, folderJoin, Path.basename(pathTarget), "/")
                            );
                        }

                        if (this.lockCheck(pathActionList, [...this.pathLockList, ...this.pathActionList])) {
                            helperSrc.responseBody({ state: "ko", message: this.messageLock }, response, 200);

                            return;
                        }

                        this.pathActionList.push(...pathActionList);

                        for (const path of pathList) {
                            const itemDetail = await helperSrc.fileDetail(path);

                            const pathCurrent = itemDetail.baseName ? `${pathWorkspace}${Path.dirname(path)}/` : `${pathWorkspace}${path}`;

                            const fileOrFolderMove = await helperSrc.fileOrFolderMove(
                                pathCurrent,
                                `${pathWorkspace}${folderJoin}${Path.basename(pathCurrent)}/`
                            );

                            if (typeof fileOrFolderMove !== "boolean") {
                                helperSrc.writeLog(
                                    "Workspace.ts - api() - post(/api/workspace-folder-move) - fileOrFolderMove()",
                                    fileOrFolderMove.toString()
                                );

                                this.lockRemove(pathActionList, this.pathActionList);

                                helperSrc.responseBody({ state: "ko", message: this.messageMoveFailed }, response, 500);

                                return;
                            }
                        }

                        this.lockRemove(pathActionList, this.pathActionList);

                        helperSrc.responseBody({ state: "ok", message: "" }, response, 200);
                    }
                }
            }
        );

        this.app.post(
            "/api/workspace-info-query",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];
                const body = request.body as modelWorkspace.IapiInfoQueryBody;

                const name = body.name;

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-info-query) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else {
                    const info = await this.tableSelect(mcpSessionId, name);

                    if (!info) {
                        helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-info-query) - tableSelect()", "Failed to read.");

                        helperSrc.responseBody({ state: "ko", message: this.messageReadFailed }, response, 500);
                    } else if (!info.id) {
                        helperSrc.responseBody({ state: "ko", message: "Item info not found." }, response, 200);
                    } else {
                        helperSrc.responseBody(
                            {
                                state: "ok",
                                message: "",
                                data: {
                                    id: info.id,
                                    documentType: info.documentType,
                                    tag: info.tag,
                                    note: info.note
                                }
                            },
                            response,
                            200
                        );
                    }
                }
            }
        );

        this.app.post(
            "/api/workspace-info-update",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];
                const body = request.body as modelWorkspace.IapiInfoUpdateBody;

                const id = body.id;
                const documentType = body.documentType;
                const tag = body.tag;
                const note = body.note;

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-info-update) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else {
                    const errorMessageList = this.checkField(null, documentType, tag, note);

                    if (errorMessageList.length > 0) {
                        helperSrc.responseBody({ state: "ko", message: errorMessageList }, response, 200);
                    } else {
                        const isTableUpdate = await this.tableUpdate(mcpSessionId, id, documentType, tag, note);

                        if (!isTableUpdate) {
                            helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-info-update) - tableUpdate()", "Failed to update.");

                            helperSrc.responseBody({ state: "ko", message: this.messageUpdateFailed }, response, 500);
                        } else {
                            helperSrc.responseBody({ state: "ok", message: "Info updated successfully." }, response, 200);
                        }
                    }
                }
            }
        );

        this.app.post(
            "/api/workspace-graphify-start",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];

                const pathWorkspace = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`;

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-graphify-start) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else {
                    const pathFileList = await this.pathItemList(pathWorkspace);

                    const documentList: string[] = [];

                    let isLock = false;

                    for (const pathFile of pathFileList) {
                        const fileDetail = await helperSrc.fileDetail(pathFile);

                        if (fileDetail.category === "document" && (await helperSrc.fileOrFolderExists(`${pathWorkspace}${pathFile}`))) {
                            const pathItem = Path.join(pathWorkspace, Path.dirname(pathFile), "/");

                            const pathActionList = [pathItem, Path.join(mcpSessionId, fileDetail.name, "/")];

                            if (this.lockCheck(pathActionList, this.pathActionList)) {
                                isLock = true;
                            } else {
                                documentList.push(pathFile);

                                if (this.sessionObject[mcpSessionId] && !this.pathLockList.includes(pathItem)) {
                                    this.pathLockList.push(pathItem);

                                    graphifyProcess.databaseStore(mcpSessionId, pathFile).finally(() => {
                                        this.lockRemove([pathItem], this.pathLockList);
                                    });
                                }
                            }
                        }
                    }

                    if (documentList.length === 0) {
                        helperSrc.responseBody(
                            { state: "ko", message: isLock ? this.messageLock : "No documents found for graphify." },
                            response,
                            200
                        );
                    } else {
                        helperSrc.responseBody({ state: "ok", message: "", data: documentList }, response, 200);
                    }
                }
            }
        );

        this.app.post(
            "/api/workspace-graphify-check",
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            async (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];
                const body = request.body as modelWorkspace.IapiGraphifyCheckBody;

                const pathFile = body.pathFile;

                const pathWorkspace = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`;

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-graphify-check) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else if (!helperSrc.checkPath(pathWorkspace, pathFile)) {
                    helperSrc.responseBody({ state: "ko", message: this.messagePathInvalid }, response, 200);
                } else {
                    const fileDetail = await helperSrc.fileDetail(pathFile);

                    const pathCurrent = fileDetail.baseName ? `${pathWorkspace}${Path.dirname(pathFile)}/` : `${pathWorkspace}${pathFile}`;

                    helperSrc.findPathFileRecursive(pathCurrent, "*").then((pathFileList) => {
                        let state = "ongoing";
                        let message = "";

                        for (let a = 0; a < pathFileList.length; a++) {
                            const pathFile = pathFileList[a];

                            if (pathFile.endsWith(".graphify_done")) {
                                state = "success";

                                break;
                            } else if (pathFile.endsWith(".fail")) {
                                state = "failed";
                                message = "Failed to process the document.";

                                break;
                            }
                        }

                        helperSrc.responseBody({ state, message }, response, 200);
                    });
                }
            }
        );

        this.app.get(
            "/api/workspace-graphify-show",
            this.limiter,
            Ca.authenticationMiddleware,
            Ca.identityMiddleware("mcp-session-id"),
            (request: Request, response: Response) => {
                const mcpSessionId = request.headers["mcp-session-id"];

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - get(/api/workspace-graphify-show) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: this.messageHeaderInvalid }, response, 500);
                } else {
                    const pathFile = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/graphify.html`;

                    helperSrc.fileReadStream(pathFile).then((resultFileReadStream) => {
                        if (!Buffer.isBuffer(resultFileReadStream)) {
                            helperSrc.writeLog(
                                "Workspace.ts - api() - get(/api/workspace-graphify-show) - fileReadStream()",
                                resultFileReadStream.toString()
                            );

                            helperSrc.responseBody({ state: "ko", message: this.messageReadFailed }, response, 500);
                        } else {
                            helperSrc.responseBody({ state: "ok", message: "", data: resultFileReadStream.toString("utf-8") }, response, 200);
                        }
                    });
                }
            }
        );
    };
}
