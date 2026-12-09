import { launch } from "chrome-launcher";
import Dns from "dns";
import Net from "net";

// Source
import * as helperSrc from "../../HelperSrc.js";
import * as modelTool from "../../model/Tool.js";

const blockList = new Net.BlockList();
blockList.addSubnet("0.0.0.0", 8, "ipv4");
blockList.addSubnet("10.0.0.0", 8, "ipv4");
blockList.addSubnet("100.64.0.0", 10, "ipv4");
blockList.addSubnet("127.0.0.0", 8, "ipv4");
blockList.addSubnet("169.254.0.0", 16, "ipv4");
blockList.addSubnet("172.16.0.0", 12, "ipv4");
blockList.addSubnet("192.168.0.0", 16, "ipv4");
blockList.addSubnet("::", 128, "ipv6");
blockList.addSubnet("::1", 128, "ipv6");
blockList.addSubnet("fc00::", 7, "ipv6");
blockList.addSubnet("fe80::", 10, "ipv6");

const urlCheck = async (url: string): Promise<string> => {
    const urlObject = new URL(url);

    if (urlObject.protocol !== "http:" && urlObject.protocol !== "https:") {
        return "allow";
    }

    const hostname = urlObject.hostname.replace(/^\[|\]$/g, "");

    return Dns.promises
        .lookup(hostname, { all: true })
        .then((addressList) => {
            let result = "allow";

            for (let a = 0; a < addressList.length; a++) {
                const address = addressList[a];

                if (address.family === 6 && blockList.check(address.address, "ipv6")) {
                    result = "block";

                    break;
                } else if (address.family === 4 && blockList.check(address.address, "ipv4")) {
                    result = "block";

                    break;
                }
            }

            return result;
        })
        .catch((error: Error) => {
            helperSrc.writeLog("Chrome.ts - urlCheck() - lookup() - catch()", error.message);

            return "unresolved";
        });
};

export const execute = async (urlPage: string): Promise<modelTool.IbrowserChrome> => {
    const pathExtension = "/home/app/docker/ce_microsoft_sso";

    const flagBaseList: string[] = [
        "--ozone-platform=x11",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--no-first-run",
        "--no-default-browser-check",
        "--hide-crash-restore-bubble",
        "--window-position=0,0",
        "--window-size=1920,1080"
    ];

    const flagRdpList: string[] = ["--remote-debugging-pipe", "--enable-unsafe-extension-debugging"];

    const environmentList: NodeJS.ProcessEnv = {
        ...process.env,
        XDG_SESSION_TYPE: "x11"
    };

    delete environmentList["WAYLAND_DISPLAY"];

    const app = await launch({
        chromeFlags: [...flagBaseList, ...flagRdpList],
        startingUrl: "about:blank",
        chromePath: "/usr/bin/google-chrome",
        ignoreDefaultFlags: true,
        envVars: environmentList
    });

    const remotePipe = app.remoteDebuggingPipes;

    if (!remotePipe) {
        helperSrc.writeLog("Chrome.ts - execute() - Error", "Remote-debugging-pipe is not available.");

        app.kill();

        return { image: "", message: "Service not available." };
    }

    const commandPendingObject: Record<number, modelTool.IbrowserChromeCommandPending> = {};
    const urlCheckObject: Record<string, Promise<string>> = {};

    let commandId = 0;
    let pending = "";
    let frameId = "";
    let isClose = false;
    let loadResolve: (result: string) => void = () => {};

    const commandSend = (method: string, params: Record<string, unknown>, sessionId: string): Promise<modelTool.IbrowserChromeCommandResult> => {
        return new Promise((resolve, reject) => {
            commandId++;

            const command: modelTool.IbrowserChromeCommand = { id: commandId, method, params };

            if (sessionId !== "") {
                command.sessionId = sessionId;
            }

            commandPendingObject[commandId] = { resolve, reject };

            remotePipe.outgoing.write(`${JSON.stringify(command)}\x00`);
        });
    };

    const commandReject = (message: string): void => {
        if (isClose) {
            return;
        }

        const idList = Object.keys(commandPendingObject);

        for (let a = 0; a < idList.length; a++) {
            const id = parseInt(idList[a]);

            commandPendingObject[id].reject(new Error(message));

            delete commandPendingObject[id];
        }

        loadResolve("close");
    };

    const requestPaused = (messageObject: modelTool.IbrowserChromeMessage): void => {
        const params = messageObject.params;
        const sessionId = messageObject.sessionId;

        if (params && sessionId) {
            const urlRequest = params.request.url;

            if (!urlCheckObject[urlRequest]) {
                urlCheckObject[urlRequest] = urlCheck(urlRequest);
            }

            void urlCheckObject[urlRequest].then((resultUrlCheck) => {
                if (resultUrlCheck === "allow") {
                    commandSend("Fetch.continueRequest", { requestId: params.requestId }, sessionId).catch((error: Error) => {
                        helperSrc.writeLog("Chrome.ts - execute() - requestPaused() - continueRequest - catch()", error.message);
                    });
                } else {
                    let errorReason = "NameNotResolved";

                    if (resultUrlCheck === "block") {
                        errorReason = "AccessDenied";

                        if (params.resourceType === "Document" && params.frameId === frameId) {
                            loadResolve("block");
                        }
                    }

                    commandSend("Fetch.failRequest", { requestId: params.requestId, errorReason }, sessionId).catch((error: Error) => {
                        helperSrc.writeLog("Chrome.ts - execute() - requestPaused() - failRequest - catch()", error.message);
                    });
                }
            });
        }
    };

    remotePipe.outgoing.on("error", () => {
        commandReject("Chrome.ts - execute() - outgoing - onerror(): Pipe interrupted.");
    });

    remotePipe.incoming.on("error", () => {
        commandReject("Chrome.ts - execute() - incoming - onerror(): Pipe interrupted.");
    });

    remotePipe.incoming.on("close", () => {
        commandReject("Chrome.ts - execute() - incoming - onclose(): Pipe closed before response.");
    });

    remotePipe.incoming.on("data", (chunk: Buffer) => {
        pending += chunk.toString();

        let end = pending.indexOf("\x00");

        while (end !== -1) {
            const message = pending.slice(0, end);

            pending = pending.slice(end + 1);

            end = pending.indexOf("\x00");

            if (helperSrc.jsonCheck(message)) {
                const messageObject = JSON.parse(message) as modelTool.IbrowserChromeMessage;

                if (typeof messageObject.id === "number" && commandPendingObject[messageObject.id]) {
                    const commandPending = commandPendingObject[messageObject.id];

                    delete commandPendingObject[messageObject.id];

                    if (messageObject.result) {
                        commandPending.resolve(messageObject.result);
                    } else if (messageObject.error) {
                        commandPending.reject(new Error(messageObject.error.message));
                    } else {
                        commandPending.reject(new Error("Invalid command response."));
                    }
                } else if (messageObject.method === "Page.loadEventFired") {
                    loadResolve("load");
                } else if (messageObject.method === "Fetch.requestPaused") {
                    requestPaused(messageObject);
                }
            }
        }
    });

    const capture = async (): Promise<modelTool.IbrowserChrome> => {
        await commandSend("Extensions.loadUnpacked", { path: pathExtension }, "").catch((error: Error) => {
            helperSrc.writeLog("Chrome.ts - execute() - capture() - loadUnpacked - catch()", error.message);
        });

        const target = await commandSend("Target.createTarget", { url: "about:blank" }, "");
        const attach = await commandSend("Target.attachToTarget", { targetId: target.targetId, flatten: true }, "");

        await commandSend("Page.enable", {}, attach.sessionId);
        await commandSend("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, attach.sessionId);

        const frameTree = await commandSend("Page.getFrameTree", {}, attach.sessionId);

        frameId = frameTree.frameTree.frame.id;

        const resultLoad = await new Promise<string>((resolve) => {
            const timeout = setTimeout(() => {
                resolve("timeout");
            }, 30000);

            loadResolve = (result: string) => {
                clearTimeout(timeout);

                resolve(result);
            };

            commandSend("Page.navigate", { url: urlPage }, attach.sessionId)
                .then((navigate) => {
                    if (navigate.errorText) {
                        helperSrc.writeLog("Chrome.ts - execute() - capture() - navigate - Error", navigate.errorText);

                        loadResolve("error");
                    }
                })
                .catch((error: Error) => {
                    helperSrc.writeLog("Chrome.ts - execute() - capture() - navigate - catch()", error.message);

                    loadResolve("error");
                });
        });

        if (resultLoad === "block") {
            return { image: "", message: "Invalid url." };
        } else if (resultLoad === "timeout") {
            return { image: "", message: "The page did not load in time." };
        } else if (resultLoad !== "load") {
            return { image: "", message: "The page could not be loaded." };
        }

        const screenshot = await commandSend("Page.captureScreenshot", { format: "jpeg", quality: 80 }, attach.sessionId);

        return { image: screenshot.data, message: "" };
    };

    const result = await capture().catch((error: Error) => {
        helperSrc.writeLog("Chrome.ts - execute() - capture() - catch()", error.message);

        return { image: "", message: "Service not available." };
    });

    isClose = true;

    app.kill();

    return result;
};
