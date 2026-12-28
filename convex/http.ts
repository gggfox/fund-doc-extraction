import { httpRouter } from "convex/server";
import { SOURCE_FILE_PATH } from "../src/lib/sourceFile";
import { httpAction } from "./_generated/server";
import { serveSourceFile, sourceFilePreflight } from "./sourceFile";

const http = httpRouter();

http.route({ path: SOURCE_FILE_PATH, method: "GET", handler: httpAction(serveSourceFile) });
http.route({ path: SOURCE_FILE_PATH, method: "OPTIONS", handler: httpAction(async () => sourceFilePreflight()) });

export default http;
