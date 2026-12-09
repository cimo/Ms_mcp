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

    // Method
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

    private tableInsert = async (mcpSessionId: string, name: string): Promise<boolean> => {
        let isResult = false;

        if (mcpSessionId !== "") {
            isResult = await database.pool
                .query(`INSERT INTO "${mcpSessionId}_workspace" (name, delete) VALUES ($1, false);`, [name])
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
        name: string | null,
        documentType: string | null,
        tag: string | null,
        note: string | null
    ): Promise<boolean> => {
        let isResult = false;

        if (mcpSessionId !== "") {
            isResult = await database.pool
                .query(
                    `UPDATE "${mcpSessionId}_workspace" SET name = COALESCE($1, name), document_type = COALESCE($2, document_type), tag = COALESCE($3, tag), note = COALESCE($4, note) WHERE id = $5;`,
                    [name, documentType, tag, note, id]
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

    private tableDelete = async (mcpSessionId: string, id: number): Promise<boolean> => {
        let isResult = false;

        if (mcpSessionId !== "") {
            isResult = await database.pool
                .query(`UPDATE "${mcpSessionId}_workspace" SET delete = true WHERE id = $1;`, [id])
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

    private fileDelete = async (mcpSessionId: string, fileName: string): Promise<void> => {
        if (this.sessionObject[mcpSessionId]) {
            await graphifyProcess.databaseDelete(mcpSessionId, fileName);
        }

        const fileData = await this.tableSelect(mcpSessionId, fileName);

        if (fileData && fileData.id) {
            await this.tableDelete(mcpSessionId, fileData.id);
        }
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

                return { state: "error", message: "Service not available." };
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
                helperSrc.writeLog("Workspace.ts - apiExtractCheck() - catch()", error.message);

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
                    helperSrc.writeLog("Workspace.ts - apiExtractCancel() - Error", data.response.message as string);
                }

                return data.response;
            })
            .catch((error: Error) => {
                helperSrc.writeLog("Workspace.ts - apiExtractCancel() - catch()", error.message);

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
            return { state: "ko", message: "Upload cancelled." };
        }

        if (resultExtract.state !== "ok") {
            return resultExtract;
        }

        const fileWriteStreamResult = await helperSrc.fileWriteStream(`${pathCurrent}result.md`, Buffer.from(resultExtract.data as string));

        if (typeof fileWriteStreamResult !== "boolean") {
            helperSrc.writeLog("Workspace.ts - extract() - fileWriteStream()", fileWriteStreamResult.toString());

            return { state: "error", message: "Service not available." };
        }

        return { state: "ok", message: "" };
    };

    constructor(app: Express.Express, limiter: RateLimitRequestHandler, sessionObject: Record<string, modelServer.Isession>) {
        this.app = app;
        this.limiter = limiter;
        this.sessionObject = sessionObject;
        this.controllerUpload = new ControllerUpload();
        this.pathProcessList = [];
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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header.", data: pathFile }, response, 500);
                } else if (fileNameDecode === "") {
                    helperSrc.responseBody({ state: "ko", message: "Invalid file name.", data: pathFile }, response, 200);
                } else if (typeof folderJoin === "string" && !helperSrc.checkPath(pathWorkspace, folderJoin)) {
                    helperSrc.responseBody({ state: "ko", message: "Invalid path.", data: pathFile }, response, 200);
                } else {
                    if (folderJoin) {
                        pathWorkspace = `${pathWorkspace}${folderJoin}/`;
                    }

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
                                    const isTableInsert = await this.tableInsert(mcpSessionId, fileDetail.name);

                                    if (!isTableInsert) {
                                        helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-upload) - tableInsert()", "Failed to insert.");

                                        helperSrc.responseBody({ state: "ko", message: "Failed to insert." }, response, 500);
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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
                } else if (folderJoin && !helperSrc.checkPath(pathWorkspace, folderJoin)) {
                    helperSrc.responseBody({ state: "ko", message: "Invalid path." }, response, 200);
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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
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

                            helperSrc.responseBody({ state: "ko", message: "Failed to read." }, response, 500);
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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
                } else {
                    for (let a = 0; a < pathList.length; a++) {
                        const itemDetail = await helperSrc.fileDetail(pathList[a]);

                        const pathTarget = itemDetail.baseName ? Path.dirname(pathList[a]) : pathList[a];

                        if (!helperSrc.checkPathChild(pathWorkspace, pathTarget)) {
                            helperSrc.responseBody({ state: "ko", message: "Invalid path." }, response, 200);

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

                        let pathFileList: string[] = [];

                        if (!itemDetail.baseName) {
                            pathFileList = await helperSrc.readAllLevelPathFileRecursive(pathCurrent);
                        }

                        const fileOrFolderDelete = await helperSrc.fileOrFolderDelete(pathCurrent);

                        if (typeof fileOrFolderDelete !== "boolean") {
                            helperSrc.writeLog(
                                "Workspace.ts - api() - post(/api/workspace-delete) - fileOrFolderDelete()",
                                fileOrFolderDelete.toString()
                            );

                            helperSrc.responseBody({ state: "ko", message: "Failed to delete." }, response, 500);

                            return;
                        } else {
                            if (itemDetail.baseName) {
                                if ((await helperSrc.findPathDirnameRecursive(pathWorkspace, itemDetail.name)) === "") {
                                    await this.fileDelete(mcpSessionId, itemDetail.name);
                                }
                            } else {
                                for (const pathFile of pathFileList) {
                                    const fileDetail = await helperSrc.fileDetail(pathFile);

                                    if ((await helperSrc.findPathDirnameRecursive(pathWorkspace, fileDetail.name)) === "") {
                                        await this.fileDelete(mcpSessionId, fileDetail.name);
                                    }
                                }
                            }
                        }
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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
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
                        helperSrc.responseBody({ state: "ko", message: "Invalid path." }, response, 200);

                        return;
                    }

                    const errorMessageList = this.checkField(name, null, null, null);

                    if (await helperSrc.fileOrFolderExists(`${pathWorkspace}${pathTargetNew}`)) {
                        errorMessageList.push("Name already exists.");
                    }

                    if (errorMessageList.length > 0) {
                        helperSrc.responseBody({ state: "ko", message: errorMessageList }, response, 200);
                    } else {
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

                        if (fileDetailOld.baseName) {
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

                        if (typeof fileOrFolderRename !== "boolean") {
                            helperSrc.writeLog(
                                "Workspace.ts - api() - post(/api/workspace-rename) - fileOrFolderRename()",
                                fileOrFolderRename.toString()
                            );

                            helperSrc.responseBody({ state: "ko", message: "Failed to rename." }, response, 500);
                        } else if (graphifyTableUpdate === "error") {
                            helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-rename) - graphifyTableUpdate()", "Failed to rename.");

                            helperSrc.responseBody({ state: "ko", message: "Failed to rename." }, response, 500);
                        } else {
                            let isTableUpdate = false;

                            const fileData = await this.tableSelect(mcpSessionId, fileDetailOld.name);

                            if (fileData && fileData.id) {
                                isTableUpdate = await this.tableUpdate(
                                    mcpSessionId,
                                    fileData.id,
                                    `${name}.${fileDetailOld.extension}`,
                                    null,
                                    null,
                                    null
                                );
                            }

                            if (!isTableUpdate) {
                                helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-rename) - tableUpdate()", "Failed to update.");

                                helperSrc.responseBody({ state: "ko", message: "Failed to update." }, response, 500);
                            } else {
                                helperSrc.responseBody({ state: "ok", message: "" }, response, 200);
                            }
                        }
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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
                } else if (folderJoin && !helperSrc.checkPath(pathWorkspace, folderJoin)) {
                    helperSrc.responseBody({ state: "ko", message: "Invalid path." }, response, 200);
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
                        errorMessageList.push("Name already exists.");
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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
                } else {
                    if (!helperSrc.checkPath(pathWorkspace, folderJoin)) {
                        helperSrc.responseBody({ state: "ko", message: "Invalid path." }, response, 200);

                        return;
                    }

                    for (let a = 0; a < pathList.length; a++) {
                        const itemDetail = await helperSrc.fileDetail(pathList[a]);

                        const pathTarget = itemDetail.baseName ? Path.dirname(pathList[a]) : pathList[a];

                        if (!helperSrc.checkPathChild(pathWorkspace, pathTarget)) {
                            helperSrc.responseBody({ state: "ko", message: "Invalid path." }, response, 200);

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
                            errorMessageList.push("Failed to move.");

                            break;
                        } else if (await helperSrc.fileOrFolderExists(`${pathWorkspace}${folderJoin}${Path.basename(pathFolder)}/`)) {
                            errorMessageList.push("Failed to move.");

                            break;
                        } else if (!itemDetail.baseName) {
                            const pathRelative = Path.relative(path, folderJoin);

                            if (pathRelative === "" || (pathRelative !== ".." && !pathRelative.startsWith(`../`))) {
                                errorMessageList.push("Failed to move.");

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

                                helperSrc.responseBody({ state: "ko", message: "Failed to move." }, response, 500);

                                return;
                            }
                        }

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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
                } else {
                    const info = await this.tableSelect(mcpSessionId, name);

                    if (!info) {
                        helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-info-query) - tableSelect()", "Failed to read.");

                        helperSrc.responseBody({ state: "ko", message: "Failed to read." }, response, 500);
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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
                } else {
                    const errorMessageList = this.checkField(null, documentType, tag, note);

                    if (errorMessageList.length > 0) {
                        helperSrc.responseBody({ state: "ko", message: errorMessageList }, response, 200);
                    } else {
                        const isTableUpdate = await this.tableUpdate(mcpSessionId, id, null, documentType, tag, note);

                        if (!isTableUpdate) {
                            helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-info-update) - tableUpdate()", "Failed to update.");

                            helperSrc.responseBody({ state: "ko", message: "Failed to update." }, response, 500);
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

                if (typeof mcpSessionId !== "string") {
                    helperSrc.writeLog("Workspace.ts - api() - post(/api/workspace-graphify-start) - Error", "Missing or invalid header.");

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
                } else {
                    const pathFileList = await helperSrc.readAllLevelPathFileRecursive(
                        `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`
                    );

                    const documentList: string[] = [];

                    for (const pathFile of pathFileList) {
                        const fileDetail = await helperSrc.fileDetail(pathFile);

                        if (fileDetail.category === "document") {
                            documentList.push(pathFile);

                            if (this.sessionObject[mcpSessionId]) {
                                graphifyProcess.databaseStore(mcpSessionId, pathFile);
                            }
                        }
                    }

                    if (documentList.length === 0) {
                        helperSrc.responseBody({ state: "ko", message: "No documents found for graphify." }, response, 200);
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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
                } else if (!helperSrc.checkPath(pathWorkspace, pathFile)) {
                    helperSrc.responseBody({ state: "ko", message: "Invalid path." }, response, 200);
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

                    helperSrc.responseBody({ state: "ko", message: "Missing or invalid header." }, response, 500);
                } else {
                    const pathFile = `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/graphify.html`;

                    helperSrc.fileReadStream(pathFile).then((resultFileReadStream) => {
                        if (!Buffer.isBuffer(resultFileReadStream)) {
                            helperSrc.writeLog(
                                "Workspace.ts - api() - get(/api/workspace-graphify-show) - fileReadStream()",
                                resultFileReadStream.toString()
                            );

                            helperSrc.responseBody({ state: "ko", message: "Failed to read." }, response, 500);
                        } else {
                            helperSrc.responseBody({ state: "ok", message: "", data: resultFileReadStream.toString("utf-8") }, response, 200);
                        }
                    });
                }
            }
        );
    };
}
