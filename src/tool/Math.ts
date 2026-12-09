import { z } from "zod";

// Source
import * as helperSrc from "../HelperSrc.js";
import * as modelServer from "../model/Server.js";
import * as modelTool from "../model/Tool.js";
import * as mathExpression from "./math/Expression.js";

export default class Math {
    // Variable
    private sessionObject: Record<string, modelServer.Isession>;

    inputSchema;

    // Method
    constructor(sessionObject: Record<string, modelServer.Isession>) {
        this.sessionObject = sessionObject;

        this.inputSchema = z.object({
            expression: z
                .union([z.string(), z.number(), z.array(z.string()), z.null()])
                .default("")
                .describe("Is the full math expression that needs to be evaluated.")
        });
    }

    execute = (): modelTool.Irpc<typeof this.inputSchema> => {
        const name = "math_expression";

        const config = {
            description: ["Evaluate a math expression."].join("\n"),
            inputSchema: this.inputSchema,
            _meta: {
                icon: "math.svg",
                example: ["- Calculate this: 1 + 2 * 3"].join("\n"),
                inputInstruction: [
                    "You can receive ONLY 1 instruction (is impossible have more instructions on the same time) from the user prompt:",
                    "Number 1 is used for evaluating a math expression.",
                    `1. From the user prompt, you MUST need to extract and build the json schema using ONLY the following parameters -> Parameter 1 - expression: ${this.inputSchema.shape.expression.description}`
                ].join("\n"),
                argumentObject: this.inputSchema.parse({})
            }
        };

        const content = async (argument: z.infer<typeof this.inputSchema>, extra: { sessionId?: string }) => {
            let result = "";

            if (extra.sessionId && this.sessionObject[extra.sessionId]) {
                let resultExecute = "";

                const expression = helperSrc.zodText(argument.expression);

                if (expression.trim() === "") {
                    resultExecute = "The expression is missing.";
                } else {
                    resultExecute = mathExpression.execute(expression);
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
