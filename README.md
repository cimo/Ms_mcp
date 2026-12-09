# Ms_mcp
Microservice mcp.

Depend on "Ms_cronjob" (use "ms_cronjob-volume" to share the certificate).

It's possible to use a custom certificate instead of self‑signed.
Just add it to the "/certificate/custom/" folder and change the env variable before build the container.

## Info:
- Cross platform (Windows, Linux)
- Tool: Antivirus scanner, Browser chrome, Graphify, Math, Playwright, Security scanner.
- Agent: Work in progress..

## Trust proxy
For forward the ip of the user, when this microservice is called from a proxy or from another service, add the ip of the machine that connects directly to the microservice to "MS_M_TRUST_PROXY" in "env/local.env":
```
MS_M_TRUST_PROXY='loopback,x.x.x.x'
```

## Installation
1. For build and up write on host terminal:
```
bash docker/container_execute.sh "local" "build-up"
```

2. Just for up write on host terminal:
```
bash docker/container_execute.sh "local" "up"
```

## Reset
1. Delete this from the root:
    - .cache
    - .local
    - .npm
    - .pki
    - .venv
    - dist
    - node_modules
    - package-lock.json

2. Follow the "Installation" instructions.

## Gui
1. For execute "Chrome" GUI write on container terminal:
```
bash script/chrome.sh
```
