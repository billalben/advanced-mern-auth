import { randomUUID } from "node:crypto";
import { pinoHttp } from "pino-http";
import { logger } from "../../../config/logger";

const REQUEST_ID_HEADER = "x-request-id";
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

const getIncomingRequestId = (
  value: string | string[] | undefined,
): string | undefined => {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!candidate) return undefined;

  const trimmed = candidate.trim();
  return REQUEST_ID_PATTERN.test(trimmed) ? trimmed : undefined;
};

export const httpLogger = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const id =
      getIncomingRequestId(req.headers[REQUEST_ID_HEADER]) ?? randomUUID();
    res.setHeader(REQUEST_ID_HEADER, id);
    return id;
  },
});
