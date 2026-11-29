# METADATA
# title: Local Compose services must use pinned images and loopback ports
# description: Require version and digest pins, and keep published services on IPv4 loopback.
# custom:
#   id: SPAREKEY-COMPOSE-001
#   severity: HIGH
#   input:
#     selector:
#       - type: yaml
package user.compose.local_services

import rego.v1

deny contains msg if {
    some name, service in input.services
    not regex.match(":v?[0-9][^@]*@sha256:[a-f0-9]{64}$", object.get(service, "image", ""))
    msg := sprintf("%s must specify an image version and digest", [name])
}

deny contains msg if {
    some name, service in input.services
    some port in service.ports
    not loopback(port)
    msg := sprintf("%s must publish ports on 127.0.0.1", [name])
}

deny contains msg if {
    some name, service in input.services
    service.network_mode == "host"
    msg := sprintf("%s must use an isolated network", [name])
}

loopback(port) if {
    is_string(port)
    startswith(port, "127.0.0.1:")
}

loopback(port) if {
    port.host_ip == "127.0.0.1"
}
