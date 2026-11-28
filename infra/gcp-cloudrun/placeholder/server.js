Bun.serve({
  hostname: "0.0.0.0",
  port: Number(process.env.PORT ?? 8080),
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/healthz") return new Response("ok\n");
    if (path === "/") return new Response("Berlin Big Hack Cloud Run placeholder\n");

    return new Response("Not found\n", { status: 404 });
  },
});
