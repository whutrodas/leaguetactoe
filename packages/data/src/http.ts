/** GET a URL and parse the JSON. Failures name the URL (Node's own fetch error doesn't). */
export async function getJson(fetchFn: typeof fetch, url: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(url);
  } catch (error) {
    // Node's fetch only says "fetch failed"; the real reason is in error.cause.
    const reason = error instanceof Error ? (error.cause ?? error.message) : error;
    throw new Error(`GET ${url} failed: ${String(reason)}`, { cause: error });
  }
  if (!response.ok) {
    throw new Error(`GET ${url} failed: ${response.status} ${response.statusText}`);
  }
  return response.json();
}
