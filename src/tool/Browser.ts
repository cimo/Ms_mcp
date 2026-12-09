import { z } from "zod";

// Source
import * as helperSrc from "../HelperSrc.js";
import * as modelServer from "../model/Server.js";
import * as modelTool from "../model/Tool.js";

export default class Browser {
    // Variable
    private sessionObject: Record<string, modelServer.Isession>;

    inputSchemaChrome;

    // Method
    constructor(sessionObject: Record<string, modelServer.Isession>) {
        this.sessionObject = sessionObject;

        this.inputSchemaChrome = z.object({
            url: z
                .union([z.string(), z.number(), z.array(z.string()), z.null()])
                .default("")
                .describe("Is the url of the page that the user is asking to open.")
        });
    }

    execute = (): modelTool.Irpc<typeof this.inputSchemaChrome> => {
        const name = "browser_chrome";

        const config = {
            description: ["Open a page in the browser chrome and return the screenshot."].join("\n"),
            inputSchema: this.inputSchemaChrome,
            _meta: {
                icon: "browser.svg",
                example: ["- Open the page 'https://www.wikipedia.org'."].join("\n"),
                inputInstruction: [
                    "You can receive ONLY 1 instruction (is impossible have more instructions on the same time) from the user prompt:",
                    "Number 1 is used for opening a page in the browser and taking the screenshot.",
                    `1. From the user prompt, you MUST need to extract and build the json schema using ONLY the following parameters -> Parameter 1 - url: ${this.inputSchemaChrome.shape.url.description}`
                ].join("\n"),
                argumentObject: this.inputSchemaChrome.parse({})
            }
        };

        const content = async (argument: z.infer<typeof this.inputSchemaChrome>, extra: { sessionId?: string }) => {
            let result = "";

            if (extra.sessionId && this.sessionObject[extra.sessionId]) {
                let resultRuntime: modelTool.IbrowserChrome = { image: "", message: "Service not available." };

                const url = helperSrc.zodText(argument.url);

                const runtime = this.sessionObject[extra.sessionId].runtime;

                if (!url) {
                    resultRuntime = { image: "", message: "The url is missing." };
                } else if (runtime) {
                    resultRuntime = await runtime.browserChrome(url, extra.sessionId);
                }

                result = JSON.stringify({ name, result: resultRuntime });
            }

            return {
                content: [
                    {
                        type: "text" as const,
                        text: result
                    }
                ]
            };
        };

        return { name, config, content };
    };
}
