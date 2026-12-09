import Express, { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Ca } from "@cimo/authentication/dist/src/Main.js";

// Source
import * as helperSrc from "../HelperSrc.js";
import * as modelServer from "../model/Server.js";
import * as modelTool from "../model/Tool.js";
import ToolAntivirus from "../tool/Antivirus.js";
import ToolAutomate from "../tool/Automate.js";
import ToolBrowser from "../tool/Browser.js";
import ToolGraphify from "../tool/Graphify.js";
import ToolMath from "../tool/Math.js";
import ToolSecurity from "../tool/Security.js";
import ToolPlaywright from "../tool/Playwright.js";

export default class Tool {
    // Variable
    private app: Express.Express;
    private sessionObject: Record<string, modelServer.Isession>;

    private serverName: string;
    private serverVersion: string;

    private toolAntivirus: ToolAntivirus;
    private toolAutomate: ToolAutomate;
    private toolBrowser: ToolBrowser;
    private toolGraphify: ToolGraphify;
    private toolMath: ToolMath;
    private toolSecurity: ToolSecurity;
    private toolPlaywright: ToolPlaywright;

    // Method
    constructor(app: Express.Express, sessionObject: Record<string, modelServer.Isession>) {
        this.app = app;
        this.sessionObject = sessionObject;

        this.serverName = "Microservice mcp";
        this.serverVersion = "1.0.0";

        this.toolAntivirus = new ToolAntivirus(this.sessionObject);
        this.toolAutomate = new ToolAutomate(this.sessionObject);
        this.toolBrowser = new ToolBrowser(this.sessionObject);
        this.toolGraphify = new ToolGraphify(this.sessionObject);
        this.toolMath = new ToolMath(this.sessionObject);
        this.toolSecurity = new ToolSecurity(this.sessionObject);
        this.toolPlaywright = new ToolPlaywright(this.sessionObject);
    }

    logoutRpc = (mcpSessionId: string): void => {
        if (this.sessionObject[mcpSessionId] && this.sessionObject[mcpSessionId].rpc) {
            this.sessionObject[mcpSessionId].rpc.close();
        }
    };

    toolRegistration = (server: McpServer): void => {
        server.registerTool(this.toolAutomate.screenshot().name, this.toolAutomate.screenshot().config, this.toolAutomate.screenshot().content);
        server.registerTool(this.toolAutomate.mouseMove().name, this.toolAutomate.mouseMove().config, this.toolAutomate.mouseMove().content);
        server.registerTool(this.toolAutomate.mouseClick().name, this.toolAutomate.mouseClick().config, this.toolAutomate.mouseClick().content);
        server.registerTool(this.toolGraphify.search().name, this.toolGraphify.search().config, this.toolGraphify.search().content);
        server.registerTool(this.toolBrowser.execute().name, this.toolBrowser.execute().config, this.toolBrowser.execute().content);
        server.registerTool(this.toolSecurity.execute().name, this.toolSecurity.execute().config, this.toolSecurity.execute().content);
        server.registerTool(this.toolAntivirus.execute().name, this.toolAntivirus.execute().config, this.toolAntivirus.execute().content);
        server.registerTool(this.toolPlaywright.execute().name, this.toolPlaywright.execute().config, this.toolPlaywright.execute().content);
        server.registerTool(this.toolMath.execute().name, this.toolMath.execute().config, this.toolMath.execute().content);
    };

    rpc = (): void => {
        this.app.post("/rpc", Ca.authenticationMiddleware, Ca.identityMiddleware("mcp-session-id"), async (request: Request, response: Response) => {
            const mcpSessionId = request.headers["mcp-session-id"];
            const body = request.body as modelTool.IapiRpcBody;

            if (typeof mcpSessionId === "string" && body.method === "initialize") {
                if (this.sessionObject[mcpSessionId] && this.sessionObject[mcpSessionId].rpc) {
                    helperSrc.responseBody({ state: "ok", message: "" }, response, 200);

                    return;
                }

                const rpc = new StreamableHTTPServerTransport({
                    sessionIdGenerator: () => mcpSessionId,
                    enableJsonResponse: true
                });

                this.sessionObject[mcpSessionId] = {
                    ...this.sessionObject[mcpSessionId],
                    rpc
                };

                const server = new McpServer({
                    name: this.serverName,
                    version: this.serverVersion
                });

                this.toolRegistration(server);

                await server.connect(rpc);

                await this.sessionObject[mcpSessionId].rpc.handleRequest(request, response, body);

                return;
            } else if (
                typeof mcpSessionId === "string" &&
                this.sessionObject[mcpSessionId] &&
                this.sessionObject[mcpSessionId].rpc &&
                body.method === "terminate"
            ) {
                this.sessionObject[mcpSessionId].rpc.close();

                helperSrc.responseBody({ state: "ok", message: "" }, response, 200);

                return;
            }

            if (typeof mcpSessionId !== "string" || !this.sessionObject[mcpSessionId] || !this.sessionObject[mcpSessionId].rpc) {
                helperSrc.writeLog("Tool.ts - api() - post(/rpc) - Error", "Missing or invalid header.");

                helperSrc.responseBody({ state: "ko", message: "Session not found, login again." }, response, 500);
            } else {
                await this.sessionObject[mcpSessionId].rpc.handleRequest(request, response, body);
            }
        });

        this.app.get("/rpc", Ca.authenticationMiddleware, Ca.identityMiddleware("mcp-session-id"), async (request: Request, response: Response) => {
            const mcpSessionId = request.headers["mcp-session-id"];

            if (typeof mcpSessionId !== "string" || !this.sessionObject[mcpSessionId] || !this.sessionObject[mcpSessionId].rpc) {
                helperSrc.writeLog("Tool.ts - api() - get(/rpc) - Error", "Missing or invalid header.");

                helperSrc.responseBody({ state: "ko", message: "" }, response, 500);
            } else {
                await this.sessionObject[mcpSessionId].rpc.handleRequest(request, response);
            }
        });
    };
}
