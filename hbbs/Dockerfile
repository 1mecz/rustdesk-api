# hbbs (RustDesk ID server) with the "secure TCP" key exchange that RustDesk 1.5.x expects
# from a signed-in client. Without it the signed-in app fails with
# "Failed to secure tcp: deadline has elapsed" (rustdesk/rustdesk#17081).
#
# Source: official rustdesk/rustdesk-server (master, pinned) + pull request #706, merged at build
# time. When the fix lands in an official release, switch back to image rustdesk/rustdesk-server.
# Usage stays the same as the official image: command "hbbs", data (id_ed25519 key, db) in /root.
FROM rust:1-bookworm AS build
ARG SERVER_REPO=https://github.com/rustdesk/rustdesk-server.git
ARG SERVER_COMMIT=691a45e851f68fd7144d5936990a7f7eab9278b4
ARG FIX_PR=706
ARG FIX_COMMIT=60dfed8c3fb80198d99eb085db0a353d28ea4b64
WORKDIR /src
RUN git init -q . \
 && git remote add origin "$SERVER_REPO" \
 && git fetch -q origin "$SERVER_COMMIT" "+refs/pull/$FIX_PR/head:refs/heads/fix" \
 && git checkout -q "$SERVER_COMMIT"
RUN test "$(git rev-parse refs/heads/fix)" = "$FIX_COMMIT" \
 || { echo "PR #$FIX_PR changed since it was checked - review it and update FIX_COMMIT"; exit 1; }
RUN git -c user.name=build -c user.email=build@localhost merge -q --no-edit "$FIX_COMMIT" \
 && git submodule update --init --recursive --depth 1
RUN cargo build --release --locked --bin hbbs

FROM debian:bookworm-slim
# machine-id: newer hbbs logs "Failed to get machine uid" without it (harmless, it falls back to the key)
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
 && tr -d '-' < /proc/sys/kernel/random/uuid > /etc/machine-id
COPY --from=build /src/target/release/hbbs /usr/bin/hbbs
WORKDIR /root
EXPOSE 21115 21116 21116/udp 21118
CMD ["hbbs"]
