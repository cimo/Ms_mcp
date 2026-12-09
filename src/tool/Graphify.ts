import { z } from "zod";

// Source
import * as helperSrc from "../HelperSrc.js";
import * as modelServer from "../model/Server.js";
import * as modelTool from "../model/Tool.js";
import * as graphifyProcess from "./graphify/Process.js";

export default class Graphify {
    // Variable
    private sessionObject: Record<string, modelServer.Isession>;

    inputSchemaSearch;

    // Method
    constructor(sessionObject: Record<string, modelServer.Isession>) {
        this.sessionObject = sessionObject;

        this.inputSchemaSearch = z.object({
            prompt: z
                .union([z.string(), z.number(), z.array(z.string()), z.null()])
                .default("")
                .describe(
                    "The exact content to search, extracted from the user prompt: only the subject words, WITHOUT question or intent words. Question and intent words are ONLY the interrogative ones (who, what, when, where, which, why, how) and the words that refer to the documents or the collection being searched rather than to the topic asked about, and MUST be excluded from the subject. The words that say WHAT is asked about the entities (an action, a property, a date, an event, a place, a comparison) are part of the subject and MUST stay in the value exactly as written. Whatever remains after removing the question and intent words IS the subject and MUST be the value exactly as written, even when it is a single word, unfamiliar or apparently meaningless: NEVER use an intent word as the value because the remaining subject looks empty or unknown to you."
                ),
            entity: z
                .union([z.array(z.string()), z.string(), z.number(), z.null()])
                .default([])
                .describe(
                    "Array of the key entities and topics (people, organizations, places, things, concepts) mentioned in the user prompt, WITHOUT question or intent words and WITHOUT words that refer to the documents or the collection being searched rather than to the topic asked about. Whatever remains after removing them MUST appear in the array exactly as written, even when it is a single word, unfamiliar or apparently meaningless: return an empty array ONLY when the prompt names no subject at all."
                ),
            row: z
                .union([z.array(z.number()), z.array(z.string()), z.number(), z.string(), z.null()])
                .default([])
                .describe(
                    "Array of the spreadsheet row numbers referenced in the user prompt, in any language, including the row implied by a cell reference. Empty if the prompt references no row."
                )
        });
    }

    search = (): modelTool.Irpc<typeof this.inputSchemaSearch> => {
        const name = "graphify_search";

        const config = {
            description: ["Search text in the vector database."].join("\n"),
            inputSchema: this.inputSchemaSearch,
            _meta: {
                icon: "graphify.svg",
                example: ["- Which document talk about: 'xxx'.", "- What 'Xxx.xlsx' have in column B row 2?"].join("\n"),
                inputInstruction: [
                    "You can receive ONLY 2 instructions (is impossible have more instructions on the same time) from the user prompt:",
                    "Number 1 is used for querying the RAG database for search specific content.",
                    "Number 2 is used for querying the RAG database for search specific content only in column and row.",
                    `1. From the user prompt, you MUST need to extract and build the json schema using ONLY the following parameters -> Parameter 1 - prompt: ${this.inputSchemaSearch.shape.prompt.description}, Parameter 2 - entity: ${this.inputSchemaSearch.shape.entity.description}`,
                    `2. From the user prompt, you MUST need to extract and build the json schema using ONLY the following parameters -> Parameter 1 - prompt: ${this.inputSchemaSearch.shape.prompt.description}, Parameter 2 - entity: ${this.inputSchemaSearch.shape.entity.description}, Parameter 3 - row: ${this.inputSchemaSearch.shape.row.description}`
                ].join("\n"),
                argumentObject: this.inputSchemaSearch.parse({})
            }
        };

        const content = async (argument: z.infer<typeof this.inputSchemaSearch>, extra: { sessionId?: string }) => {
            let result = "";

            if (extra.sessionId && this.sessionObject[extra.sessionId]) {
                const prompt = helperSrc.zodText(argument.prompt);
                const entityList = helperSrc.zodTextList(argument.entity);

                const pathFileList = await helperSrc.readAllLevelPathFileRecursive(
                    `${helperSrc.PATH_ROOT}${helperSrc.PATH_FILE}input/${extra.sessionId}/workspace/`
                );

                if (prompt.trim() === "" && entityList.length === 0) {
                    result = JSON.stringify({ name, result: { message: "The search text is missing." } });
                } else if (pathFileList.length === 0) {
                    result = JSON.stringify({ name, result: { message: "The workspace is empty." } });
                } else {
                    const resultSearch = await graphifyProcess.databaseSearch(
                        extra.sessionId,
                        prompt,
                        entityList,
                        helperSrc.zodNumberList(argument.row)
                    );

                    result = JSON.stringify({ name, result: JSON.parse(resultSearch) });
                }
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
