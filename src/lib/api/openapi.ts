import { FOCUSES, LEVELS, ROLES } from "@/lib/interview/types";

const err = { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
const ok = (ref: string, description = "OK") => ({ description, content: { "application/json": { schema: { $ref: `#/components/schemas/${ref}` } } } });
const idParam = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } };

/** The public API, described. A test checks every route in src/app/v1 is listed here and the other way round. */
export const OPENAPI = {
  openapi: "3.1.0",
  info: { title: "Rehearse API", version: "1.0.0", description: "Run Arjun's voice interview from your own product. Server to server: keep your key off web pages." },
  servers: [{ url: "/" }],
  security: [{ bearer: [] }],
  paths: {
    "/v1/sessions": {
      post: {
        summary: "Create an interview session",
        description: "Returns a candidateUrl to open in the candidate's browser, or drive the interview yourself with /turns. Send an Idempotency-Key to make retries safe. Reusing a key with a different request returns 422 idempotency_mismatch.",
        parameters: [{ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 64 } }],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CreateSession" } } } },
        responses: { "201": ok("Session", "Created"), "200": ok("Session", "Same Idempotency-Key and the same request as an earlier call"), "400": err, "401": err, "422": err, "429": err },
      },
    },
    "/v1/sessions/{id}": { get: { summary: "Read a session", parameters: [idParam], responses: { "200": ok("Session"), "401": err, "404": err } } },
    "/v1/sessions/{id}/turns": {
      post: {
        summary: "Send the candidate's answer, get Arjun's reaction and next question",
        description: "A claim such as 'I would add an index' is followed by up to three questions, each one rung deeper.",
        parameters: [idParam],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/Turn" } } } },
        responses: { "200": ok("TurnResult"), "400": err, "401": err, "404": err, "409": err },
      },
    },
    "/v1/sessions/{id}/finish": { post: { summary: "End the interview early", parameters: [idParam], responses: { "200": { description: "OK" }, "401": err, "404": err, "409": err } } },
    "/v1/sessions/{id}/report": { get: { summary: "The finished report", description: "Scores, a range per topic, and the candidate's own words behind each one stamped [mm:ss].", parameters: [idParam], responses: { "200": { description: "OK" }, "401": err, "404": err, "409": err } } },
  },
  webhooks: {
    "session.completed": {
      post: {
        summary: "Sent once when the interview ends",
        description: "Header Rehearse-Signature: t=<unix>,v1=<hex HMAC-SHA256 of 't.body'>. Reject deliveries older than five minutes. Rehearse-Event-Id is stable across retries.",
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Event" } } } },
        responses: { "2XX": { description: "Received" } },
      },
    },
  },
  components: {
    securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "rk_live_..." } },
    schemas: {
      Error: { type: "object", required: ["error"], properties: { error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" } } } } },
      CreateSession: {
        type: "object",
        required: ["role"],
        properties: {
          role: { enum: [...ROLES] },
          level: { enum: [...LEVELS], default: "mid" },
          focus: { enum: [...FOCUSES], default: "technical" },
          totalQuestions: { type: "integer", minimum: 3, maximum: 10, default: 6 },
          strictness: { enum: ["standard", "bar_raiser"], default: "standard", description: "bar_raiser raises the hiring bar by 8 points." },
          resumeText: { type: "string", maxLength: 20000, description: "Read once to choose topics. Not stored." },
          jdText: { type: "string", maxLength: 20000, description: "Read once to choose topics. Not stored." },
          webhookUrl: { type: "string", format: "uri", description: "https only, a public host." },
        },
      },
      Turn: { type: "object", required: ["answer"], properties: { answer: { type: "string", maxLength: 6000 }, durationSec: { type: "number", minimum: 0, maximum: 1800 } } },
      Session: { type: "object", properties: { id: { type: "string", format: "uuid" }, status: { enum: ["active", "completed"] }, currentQuestion: { type: ["string", "null"] }, candidateUrl: { type: "string" } } },
      TurnResult: { type: "object", properties: { status: { enum: ["active", "completed"] }, reaction: { type: ["string", "null"] }, next: { type: ["object", "null"] }, evaluation: { type: "object" } } },
      Event: { type: "object", properties: { id: { type: "string" }, type: { const: "session.completed" }, created: { type: "string", format: "date-time" }, data: { type: "object" } } },
    },
  },
} as const;
