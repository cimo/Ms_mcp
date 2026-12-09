import { z } from "zod";

export interface IapiRpcBody {
    jsonrpc: string;
    id?: number;
    method: string;
    params?: Record<string, unknown>;
}

export interface Irpc<TSchema extends z.ZodTypeAny> {
    name: string;
    config: {
        description: string;
        inputSchema: TSchema;
        _meta: {
            icon: string;
            example: string;
            inputInstruction: string;
            argumentObject: Record<string, unknown>;
        };
    };
    content: (
        argument: z.infer<TSchema>,
        extra: { sessionId?: string }
    ) => Promise<{
        content: Array<{ type: "text"; text: string }>;
    }>;
}

export interface IbrowserChrome {
    image: string;
    message: string;
}

export interface IbrowserChromeCommand {
    id: number;
    method: string;
    params: Record<string, unknown>;
    sessionId?: string;
}

export interface IbrowserChromeCommandResult {
    targetId: string;
    sessionId: string;
    frameTree: {
        frame: {
            id: string;
        };
    };
    errorText: string;
    data: string;
}

export interface IbrowserChromeCommandPending {
    resolve: (result: IbrowserChromeCommandResult) => void;
    reject: (error: Error) => void;
}

export interface IbrowserChromeMessage {
    id?: number;
    result?: IbrowserChromeCommandResult;
    error?: {
        message: string;
    };
    method?: string;
    sessionId?: string;
    params?: {
        requestId: string;
        request: {
            url: string;
        };
        frameId: string;
        resourceType: string;
    };
}
