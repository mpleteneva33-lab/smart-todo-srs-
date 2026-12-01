"use strict";

const http = require("node:http");
const { isDeepStrictEqual } = require("node:util");
const collection = require("./WaterTracker_API_Collection.json");
const environment = require("./WaterTracker_Local_Environment.json");

const baseUrl = new URL(environment.values.find(({ key }) => key === "base_url").value);
const examples = collection.item.flatMap(folder => folder.item.flatMap(item => item.response));

function requestTarget(url) {
  const query = new URLSearchParams(url.searchParams);
  query.sort();
  return url.pathname + (query.size ? "?" + query.toString() : "");
}

const fixtures = examples.map(example => {
  const request = example.originalRequest;
  return {
    example,
    method: request.method,
    target: requestTarget(new URL(request.url.raw.replace("{{base_url}}", baseUrl.origin))),
    body: request.body ? JSON.parse(request.body.raw) : undefined
  };
});

function sendError(response, status, code, message) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify({ error: { code, message } }));
}

const server = http.createServer(async (request, response) => {
  const exampleName = request.headers["x-mock-response-name"];
  let target;
  try {
    target = requestTarget(new URL(request.url, baseUrl));
  } catch {
    request.resume();
    sendError(response, 400, "INVALID_URL", "Некорректный адрес запроса.");
    return;
  }
  const candidates = fixtures.filter(fixture =>
    fixture.method === request.method &&
    fixture.target === target &&
    (!exampleName || fixture.example.name === exampleName)
  );

  if (!candidates.length) {
    request.resume();
    sendError(response, 404, "MOCK_EXAMPLE_NOT_FOUND", "Для этого запроса нет примера.");
    return;
  }

  let rawBody = "";
  let body;
  try {
    request.setEncoding("utf8");
    for await (const chunk of request) {
      rawBody += chunk;
    }
    if (rawBody) body = JSON.parse(rawBody);
  } catch {
    sendError(response, 400, "INVALID_JSON", "Тело запроса должно содержать корректный JSON.");
    return;
  }

  const fixture = candidates.find(candidate => isDeepStrictEqual(candidate.body, body));
  if (!fixture) {
    sendError(response, 404, "MOCK_EXAMPLE_NOT_FOUND", "Для этого тела запроса нет примера.");
    return;
  }

  const { code, header, body: exampleBody } = fixture.example;
  const headers = Object.fromEntries(header.map(({ key, value }) => [key, value]));
  response.writeHead(code, headers);
  response.end(exampleBody);
});

server.listen(Number(baseUrl.port), baseUrl.hostname, () => {
  console.log(`Water Tracker Mock · ${baseUrl.origin}`);
});
