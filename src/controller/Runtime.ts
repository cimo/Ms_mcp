import { ChildProcess } from "child_process";

// Source
import * as helperSrc from "../HelperSrc.js";
import * as modelRuntime from "../model/Runtime.js";
import * as modelTool from "../model/Tool.js";

export default class Runtime {
    private runtimeWorker: ChildProcess;

    constructor(runtimeWorker: ChildProcess) {
        this.runtimeWorker = runtimeWorker;
    }

    private callRuntimeWorker(mcpSessionId: string, tool: keyof Runtime, argumentList: unknown[]): Promise<string> {
        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                this.runtimeWorker.off("message", handler);

                reject(new Error("Timeout."));

                return;
            }, 60000);

            const id = crypto.randomUUID();

            const handler = (data: modelRuntime.IdataHandler) => {
                if (data.id === id) {
                    clearTimeout(timeout);

                    this.runtimeWorker.off("message", handler);

                    if (data.error) {
                        helperSrc.writeLog("Runtime.ts - callRuntimeWorker() - handler() - Error", data.error);

                        reject(new Error("Data error."));

                        return;
                    }

                    resolve(data.result as string);
                }
            };

            this.runtimeWorker.on("message", handler);

            this.runtimeWorker.send({ id, mcpSessionId, tool, argumentList });
        });
    }

    async automateScreenshot(mcpSessionId: string): Promise<string> {
        return this.callRuntimeWorker(mcpSessionId, "automateScreenshot", []).catch((error: Error) => {
            helperSrc.writeLog("Runtime.ts - automateScreenshot() - callRuntimeWorker() - catch()", error.message);

            return "ko";
        });
    }

    async automateMouseMove(mcpSessionId: string, x: number, y: number): Promise<string> {
        return this.callRuntimeWorker(mcpSessionId, "automateMouseMove", [x, y]).catch((error: Error) => {
            helperSrc.writeLog("Runtime.ts - automateMouseMove() - callRuntimeWorker() - catch()", error.message);

            return "ko";
        });
    }

    async automateMouseClick(mcpSessionId: string, button: number): Promise<string> {
        return this.callRuntimeWorker(mcpSessionId, "automateMouseClick", [button]).catch((error: Error) => {
            helperSrc.writeLog("Runtime.ts - automateMouseClick() - callRuntimeWorker() - catch()", error.message);

            return "ko";
        });
    }

    async browserChrome(url: string, mcpSessionId: string): Promise<modelTool.IbrowserChrome> {
        if (typeof url !== "string" || !/^https?:\/\/\S+$/i.test(url)) {
            return { image: "", message: "Invalid url." };
        }

        return this.callRuntimeWorker(mcpSessionId, "browserChrome", [url])
            .then((result) => {
                return JSON.parse(result) as modelTool.IbrowserChrome;
            })
            .catch((error: Error) => {
                helperSrc.writeLog("Runtime.ts - browserChrome() - callRuntimeWorker() - catch()", error.message);

                return { image: "", message: "Service not available." };
            });
    }
}
