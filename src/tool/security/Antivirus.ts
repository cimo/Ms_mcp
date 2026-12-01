// Source
import * as helperSrc from "../../HelperSrc.js";
import * as instance from "./Instance.js";
import * as modelHelperSrc from "../../model/HelperSrc.js";

const apiCheck = async (formData: FormData): Promise<string> => {
    return instance.sessionAntivirus.api
        .post<modelHelperSrc.IapiResponse>("/api/check", {}, formData)
        .then((resultApi) => {
            const data = resultApi.data;

            if (data.response.state !== "ok") {
                return data.response.message as string;
            }

            return data.response.data as string;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Antivirus.ts - apiCheck() - catch()", error.message);

            return "ko";
        });
};

export const execute = async (mcpSessionId: string, fileName: string): Promise<string> => {
    let result = "";

    const fileDetail = await helperSrc.fileDetail(fileName);

    const pathDirname = await helperSrc.findPathDirnameRecursive(
        `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${mcpSessionId}/workspace/`,
        fileDetail.name
    );

    if (pathDirname === "") {
        result = "The file was not found in the workspace, check the name and try again.";
    } else {
        const fileReadStream = await helperSrc.fileReadStream(`${pathDirname}${fileDetail.name}`);

        if (!Buffer.isBuffer(fileReadStream)) {
            helperSrc.writeLog("Antivirus.ts - execute() - fileReadStream()", fileReadStream.toString());

            result = "The file was not found in the workspace, check the name and try again.";
        } else {
            const buffer = Buffer.from(fileReadStream);
            const blob = new Blob([buffer], { type: fileDetail.mimeType });

            const formData = new FormData();
            formData.append("file", blob, fileDetail.name);

            result = await instance.sessionAntivirus.execute(() => apiCheck(formData));

            if (result === "ko") {
                helperSrc.writeLog("Antivirus.ts - execute() - apiCheck()", "Service not available.");

                result = "Service not available.";
            }
        }
    }

    return result;
};
