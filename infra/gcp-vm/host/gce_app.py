#!/usr/bin/python3
"""Lab-mode release activation and container start for the app VM.

  gce-app release   Fetch the promoted release (and the rollback one): download the exact
                    object generation, check SHA-256 before `docker load`, check the image ID,
                    copy the static files out for Caddy and point /var/lib/gce-app/current at it.
  gce-app run       Read secrets as the VM identity and exec `docker run` for the current image.
                    The database connection goes straight to the private IP with TLS
                    (verify-ca against the instance's own CA) and a client certificate.
  gce-app migrate   Run the release's migrations with operator-staged migrator credentials.
  gce-app psql USER Open psql with operator-staged credentials.

Operator-staged credentials live in /run/gce-migrate (password, cert, key) and are deleted
after use. Every outcome is one JSON line on stdout with an `event` field.
"""

import base64
import grp
import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

CONFIG = "/etc/gce-app/config.json"
STATE = "/var/lib/gce-app"
RUN = "/run/gce-app"
STAGED = "/run/gce-migrate"
METADATA = "http://metadata.google.internal/computeMetadata/v1"
STORAGE = "https://storage.googleapis.com"
SECRETS = "https://secretmanager.googleapis.com"
DOCKER = "/usr/bin/docker"

RELEASE = {
    "object": re.compile(r"releases/[0-9a-f]{40}/[0-9a-f-]{36}/image\.tar"),
    "generation": re.compile(r"[1-9][0-9]{0,19}"),
    "sha256": re.compile(r"[0-9a-f]{64}"),
    "image": re.compile(r"sha256:[0-9a-f]{64}"),
}
# Runtime settings the vendor secrets may carry. Everything else (DATABASE_URL, PORT,
# AUTH_*, DOCKER_*, PATH, ...) is set here or must not reach the docker CLI.
ENV_KEY = re.compile(r"(VONAGE|GRADIUM|TAVILY|CLICKHOUSE|SMS|DEMO|VERTEX)_[A-Z0-9_]{1,60}")
CONTAINER_UID = 65532
APP_SQL = "/run/gce-sql"


class Failure(Exception):
    def __init__(self, event, **fields):
        super().__init__(event)
        self.event = event
        self.fields = fields


def emit(event, **fields):
    print(json.dumps({"event": event, **fields}, sort_keys=True), flush=True)


def request(url, headers, stream=False):
    try:
        response = urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60)
    except urllib.error.HTTPError as error:
        raise Failure("gce_app.http_error", status=error.code, host=urllib.parse.urlsplit(url).hostname) from None
    if stream:
        return response
    with response:
        return response.read()


def token():
    body = request(METADATA + "/instance/service-accounts/default/token", {"Metadata-Flavor": "Google"})
    return json.loads(body)["access_token"]


def attribute(name):
    try:
        return request(METADATA + "/instance/attributes/" + name, {"Metadata-Flavor": "Google"}).decode()
    except Failure as failure:
        if failure.fields.get("status") == 404:
            return None
        raise


def parse_release(text, name):
    try:
        value = json.loads(text)
    except ValueError:
        raise Failure("release.invalid", attribute=name) from None
    if not isinstance(value, dict) or set(value) != set(RELEASE):
        raise Failure("release.invalid", attribute=name)
    for key, pattern in RELEASE.items():
        if not isinstance(value[key], str) or not pattern.fullmatch(value[key]):
            raise Failure("release.invalid", attribute=name, field=key)
    return value


def docker(*args, capture=True):
    result = subprocess.run([DOCKER, *args], capture_output=capture, text=True)
    if result.returncode != 0:
        raise Failure("release.docker_failed", command=args[0])
    return result.stdout.strip() if capture else ""


def has_image(image):
    result = subprocess.run([DOCKER, "image", "inspect", "--format", "{{.Id}}", image], capture_output=True, text=True)
    return result.returncode == 0 and result.stdout.strip() == image


def release_dir(release):
    return os.path.join(STATE, "releases", release["image"].removeprefix("sha256:"))


def download(release, bucket, path):
    """Stream the exact generation to `path`; return its SHA-256 hex digest."""
    url = "{}/storage/v1/b/{}/o/{}?alt=media&generation={}".format(
        STORAGE, bucket, urllib.parse.quote(release["object"], safe=""), release["generation"]
    )
    digest = hashlib.sha256()
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "wb") as output, request(url, {"Authorization": "Bearer " + token()}, stream=True) as body:
        while chunk := body.read(1 << 20):
            digest.update(chunk)
            output.write(chunk)
    return digest.hexdigest()


def ensure(release, bucket):
    """Make the release's image and static files available locally, verified."""
    # Remember a mismatch per (generation, expected hash): no re-download loop on restart, but a
    # corrected tuple is tried at once.
    failed = os.path.join(RUN, "failed-{}-{}".format(release["generation"], release["sha256"]))
    if os.path.exists(failed):
        raise Failure("release.checksum_mismatch", object=release["object"], generation=release["generation"], cached=True)
    if not has_image(release["image"]):
        incoming = os.path.join(STATE, "incoming")
        os.makedirs(incoming, mode=0o700, exist_ok=True)
        archive = os.path.join(incoming, release["generation"] + ".tar")
        if os.path.exists(archive):
            os.unlink(archive)
        try:
            actual = download(release, bucket, archive)
            if not hmac.compare_digest(actual, release["sha256"]):
                open(failed, "w").close()
                raise Failure("release.checksum_mismatch", object=release["object"], generation=release["generation"])
            docker("load", "--quiet", "--input", archive)
        finally:
            if os.path.exists(archive):
                os.unlink(archive)
        if not has_image(release["image"]):
            raise Failure("release.image_mismatch", object=release["object"], generation=release["generation"])
    target = release_dir(release)
    if not os.path.isdir(os.path.join(target, "web")):
        # root:caddy 0750 gates the copied files, which keep the image's read-only modes.
        os.makedirs(target, mode=0o750, exist_ok=True)
        os.chown(target, 0, grp.getgrnam("caddy").gr_gid)
        staging = tempfile.mkdtemp(dir=target)
        name = "gce-app-extract-" + release["generation"]
        subprocess.run([DOCKER, "rm", "--force", name], capture_output=True)
        docker("create", "--name", name, release["image"])
        try:
            docker("cp", name + ":/app/web", os.path.join(staging, "web"))
        finally:
            docker("rm", name)
        os.rename(os.path.join(staging, "web"), os.path.join(target, "web"))
        os.rmdir(staging)


def point_current(release):
    link = os.path.join(STATE, "current")
    temporary = link + ".new"
    if os.path.lexists(temporary):
        os.unlink(temporary)
    os.symlink(release_dir(release), temporary)
    os.replace(temporary, link)
    os.makedirs(RUN, mode=0o700, exist_ok=True)
    with open(os.path.join(RUN, "image"), "w") as output:
        output.write(release["image"])


def prune(keep):
    listed = docker("image", "ls", "--no-trunc", "--quiet", "--filter", "label=org.opencontainers.image.title=spare-key")
    for image in set(listed.split()) - keep:
        subprocess.run([DOCKER, "image", "rm", "--force", image], capture_output=True)
    releases = os.path.join(STATE, "releases")
    for entry in os.listdir(releases) if os.path.isdir(releases) else []:
        if "sha256:" + entry not in keep:
            shutil.rmtree(os.path.join(releases, entry), ignore_errors=True)


def command_release(config):
    started = time.monotonic()
    current = parse_release(attribute("app-release") or "", "app-release")
    ensure(current, config["bucket"])
    point_current(current)
    keep = {current["image"]}
    previous_text = attribute("app-release-previous")
    if previous_text:
        try:
            previous = parse_release(previous_text, "app-release-previous")
            ensure(previous, config["bucket"])
            keep.add(previous["image"])
        except Failure as failure:
            emit("release.previous_unavailable", reason=failure.event, **failure.fields)
    prune(keep)
    emit(
        "release.activated",
        object=current["object"],
        generation=current["generation"],
        image=current["image"],
        rollback_ready=len(keep) == 2,
        duration_ms=round((time.monotonic() - started) * 1000),
    )


def secret(config, name, required=True):
    url = "{}/v1/projects/{}/secrets/{}/versions/latest:access".format(SECRETS, config["project"], name)
    try:
        body = request(url, {"Authorization": "Bearer " + token()})
    except Failure as failure:
        if not required and failure.fields.get("status") in (403, 404):
            emit("secret.unavailable", secret=name, status=failure.fields["status"])
            return None
        raise Failure("secret.unavailable", secret=name, **failure.fields) from None
    return base64.b64decode(json.loads(body)["payload"]["data"]).decode()


def mapped_uid(container_uid):
    """Host UID that Docker's user-namespace remapping gives a container UID."""
    with open("/etc/subuid") as subuid:
        for line in subuid:
            user, start, _count = line.strip().split(":")
            if user == "dockremap":
                return int(start) + container_uid
    raise Failure("gce_app.no_userns_mapping")


def write_material(directory, files, owner):
    """Write certificate material to tmpfs, readable only by `owner`."""
    shutil.rmtree(directory, ignore_errors=True)
    os.makedirs(directory, mode=0o500)
    for name, content in files.items():
        path = os.path.join(directory, name)
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o400)
        with os.fdopen(descriptor, "w") as output:
            output.write(content)
        os.chown(path, owner, owner)
    os.chown(directory, owner, owner)


def database_url(user, password, host, directory):
    query = urllib.parse.urlencode(
        {
            "sslmode": "verify-ca",
            "uselibpqcompat": "true",
            "sslrootcert": directory + "/server-ca.pem",
            "sslcert": directory + "/client-cert.pem",
            "sslkey": directory + "/client-key.pem",
        }
    )
    return "postgresql://{}:{}@{}:5432/app?{}".format(user, urllib.parse.quote(password, safe=""), host, query)


def block_metadata():
    """Containers get no VM credentials: drop their HTTP traffic to the metadata server.
    DNS to the same address keeps working."""
    rule = ["DOCKER-USER", "-i", "docker0", "-d", "169.254.169.254/32", "-p", "tcp", "--dport", "80", "-j", "DROP"]
    if subprocess.run(["iptables", "-C", *rule], capture_output=True).returncode != 0:
        subprocess.run(["iptables", "-I", *rule], check=True)


def container_env(config):
    env = {}
    for name in config["env_secrets"]:
        text = secret(config, name, required=False)
        if text is None:
            continue
        try:
            values = json.loads(text)
        except ValueError:
            raise Failure("secret.invalid", secret=name) from None
        if not isinstance(values, dict):
            raise Failure("secret.invalid", secret=name)
        for key, value in values.items():
            if not ENV_KEY.fullmatch(key) or not isinstance(value, str) or "\0" in value:
                raise Failure("secret.invalid", secret=name, key=key if ENV_KEY.fullmatch(key) else None)
            env[key] = value
    return env


def command_run(config):
    with open(os.path.join(RUN, "image")) as current:
        image = current.read().strip()
    if not RELEASE["image"].fullmatch(image):
        raise Failure("release.invalid", attribute="image")
    env = container_env(config)
    material = {
        "server-ca.pem": secret(config, "gce-sql-server-ca"),
        "client-cert.pem": secret(config, "gce-sql-app-cert"),
        "client-key.pem": secret(config, "gce-sql-app-key"),
    }
    directory = os.path.join(RUN, "sql")
    write_material(directory, material, mapped_uid(CONTAINER_UID))
    env.update(
        DATABASE_URL=database_url("lab_app", secret(config, "gce-sql-app"), config["sql_host"], APP_SQL),
        AUTH_SECRET=secret(config, "gce-app-auth"),
        AUTH_ORIGIN=config["origin"],
        EDGE_IP_HEADER=config["edge_header"],
        PORT="8080",
    )
    block_metadata()
    args = [
        DOCKER, "run", "--name", "gce-app", "--pull=never",
        "--user", "{0}:{0}".format(CONTAINER_UID), "--read-only", "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges", "--tmpfs", "/tmp:rw,noexec,nosuid,size=32m",
        "--publish", "127.0.0.1:18080:8080",
        "--mount", "type=bind,src={},dst={},readonly".format(directory, APP_SQL),
    ]
    for key in sorted(env):
        args += ["--env", key]
    emit("app.starting", image=image, settings=sorted(env))
    # Values travel in the docker CLI's environment, never in argv (audit rules log argv).
    os.execve(DOCKER, [*args, image], {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", **env})


def staged(config):
    files = {}
    for name in ("password", "cert", "key"):
        with open(os.path.join(STAGED, name)) as source:
            files[name] = source.read()
    return files, secret(config, "gce-sql-server-ca")


def command_migrate(config):
    with open(os.path.join(RUN, "image")) as current:
        image = current.read().strip()
    directory = os.path.join(RUN, "migrate-sql")
    try:
        files, ca = staged(config)
        material = {"server-ca.pem": ca, "client-cert.pem": files["cert"], "client-key.pem": files["key"]}
        write_material(directory, material, mapped_uid(CONTAINER_UID))
        url = database_url("lab_migrator", files["password"].strip(), config["sql_host"], APP_SQL)
        block_metadata()
        result = subprocess.run(
            [
                DOCKER, "run", "--rm", "--pull=never", "--user", "{0}:{0}".format(CONTAINER_UID),
                "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                "--mount", "type=bind,src={},dst={},readonly".format(directory, APP_SQL),
                "--env", "DATABASE_URL", "--entrypoint", "/usr/local/bin/bun",
                image, "/app/api/migrate.js",
            ],
            env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "DATABASE_URL": url},
        )
        emit("db.migrated" if result.returncode == 0 else "db.migration_failed", image=image)
        return result.returncode
    finally:
        shutil.rmtree(directory, ignore_errors=True)
        shutil.rmtree(STAGED, ignore_errors=True)


def command_psql(config, user):
    if not re.fullmatch(r"postgres|lab_app|lab_migrator", user):
        raise Failure("gce_app.invalid_user")
    directory = os.path.join(RUN, "psql-sql")
    try:
        files, ca = staged(config)
        write_material(directory, {"server-ca.pem": ca, "client-cert.pem": files["cert"], "client-key.pem": files["key"]}, 0)
        env = {
            "PATH": "/usr/bin:/bin",
            "PGHOST": config["sql_host"],
            "PGDATABASE": "app",
            "PGUSER": user,
            "PGPASSWORD": files["password"].strip(),
            "PGSSLMODE": "verify-ca",
            "PGSSLROOTCERT": directory + "/server-ca.pem",
            "PGSSLCERT": directory + "/client-cert.pem",
            "PGSSLKEY": directory + "/client-key.pem",
        }
        return subprocess.run(["psql", "-X", "-v", "ON_ERROR_STOP=1"], env=env).returncode
    finally:
        shutil.rmtree(directory, ignore_errors=True)
        shutil.rmtree(STAGED, ignore_errors=True)


def main(argv):
    with open(CONFIG) as source:
        config = json.load(source)
    os.makedirs(RUN, mode=0o700, exist_ok=True)
    try:
        if argv == ["release"]:
            command_release(config)
        elif argv == ["run"]:
            command_run(config)
        elif argv == ["migrate"]:
            return command_migrate(config)
        elif len(argv) == 2 and argv[0] == "psql":
            return command_psql(config, argv[1])
        else:
            print(__doc__, file=sys.stderr)
            return 2
    except Failure as failure:
        emit(failure.event, **{key: value for key, value in failure.fields.items() if value is not None})
        return 1
    except OSError as error:
        emit("gce_app.io_error", path=error.filename, reason=error.strerror)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
