# SPDX-License-Identifier: AGPL-3.0-or-later
FROM alpine:3.22 AS build
ARG TARGETARCH
RUN apk add --no-cache curl unzip ca-certificates
COPY checksums.txt /tmp/
WORKDIR /tmp
RUN set -eu; case "$TARGETARCH" in amd64|arm64) ;; *) exit 1 ;; esac; \
    file="pocketbase_0.40.6_linux_${TARGETARCH}.zip"; \
    curl -fsSL "https://github.com/pocketbase/pocketbase/releases/download/v0.40.6/$file" -o "$file"; \
    grep "$file" checksums.txt | sha256sum -c -; unzip "$file" pocketbase

FROM alpine:3.22
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 gari && mkdir -p /pb/pb_data && chown gari /pb/pb_data
WORKDIR /pb
COPY --from=build /tmp/pocketbase .
COPY pb_migrations pb_migrations
COPY pb_hooks pb_hooks
COPY pb_public pb_public
USER gari
EXPOSE 8090
CMD ["/pb/pocketbase","serve","--http=0.0.0.0:8090"]
