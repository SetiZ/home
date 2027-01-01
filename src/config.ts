export type Config = {
  port: number;
  arcaneUrl: string;
  arcaneKey: string | null;
  jeanUrl: string;
  hermesUrl: string;
  hermesToken: string | null;
  hostRoot: string;
  mock: boolean;
};

const withDefault = (value: string | undefined, fallback: string): string =>
  value === undefined || value === "" ? fallback : value;

const stripTrailingSlash = (url: string): string => url.replace(/\/+$/, "");

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const port = Number(withDefault(env.PORT, "8080"));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer from 1 to 65535");
  }
  const key = env.ARCANE_KEY?.trim();
  const hermesToken = env.HERMES_TOKEN?.trim();
  return {
    port,
    arcaneUrl: stripTrailingSlash(withDefault(env.ARCANE_URL, "http://arcane:3552")),
    arcaneKey: key ? key : null,
    jeanUrl: stripTrailingSlash(withDefault(env.JEAN_URL, "http://jean:3456")),
    hermesUrl: stripTrailingSlash(withDefault(env.HERMES_URL, "http://hermes:9120")),
    hermesToken: hermesToken ? hermesToken : null,
    hostRoot: withDefault(env.HOST_ROOT, "/host"),
    mock: env.MOCK === "1",
  };
}
