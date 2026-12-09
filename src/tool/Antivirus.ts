import { z } from "zod";

// Source
import * as helperSrc from "../HelperSrc.js";
import * as modelServer from "../model/Server.js";
import * as modelTool from "../model/Tool.js";
import * as antivirusChecker from "./antivirus/Checker.js";

export default class Antivirus {
    // Variable
    private sessionObject: Record<string, modelServer.Isession>;

    inputSchema;

    // Method
    constructor(sessionObject: Record<string, modelServer.Isession>) {
        this.sessionObject = sessionObject;

        this.inputSchema = z.object({
            fileName: z
                .union([z.string(), z.number(), z.array(z.string()), z.null()])
                .default("")
                .describe("Is the file that the user is asking to check.")
        });
    }

    execute = (): modelTool.Irpc<typeof this.inputSchema> => {
        const name = "antivirus_scanner";

        const config = {
            description: ["Perform an antivirus scan on a file."].join("\n"),
            inputSchema: this.inputSchema,
            _meta: {
                icon: "security_antivirus.svg",
                example: ["- Scan the file 'Image.jpg'."].join("\n"),
                inputInstruction: [
                    "You can receive ONLY 1 instruction (is impossible have more instructions on the same time) from the user prompt:",
                    "Number 1 is used for performing an antivirus scan on a file.",
                    `1. From the user prompt, you MUST need to extract and build the json schema using ONLY the following parameters -> Parameter 1 - fileName: ${this.inputSchema.shape.fileName.description}`
                ].join("\n"),
                argumentObject: this.inputSchema.parse({})
            }
        };

        const content = async (argument: z.infer<typeof this.inputSchema>, extra: { sessionId?: string }) => {
            let result = "";

            if (extra.sessionId && this.sessionObject[extra.sessionId]) {
                let resultExecute = "";

                const fileName = helperSrc.zodText(argument.fileName);

                if (!fileName) {
                    resultExecute = "The file name is missing.";
                } else {
                    resultExecute = await antivirusChecker.execute(extra.sessionId, fileName);
                }

                result = JSON.stringify({ name, result: resultExecute });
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
