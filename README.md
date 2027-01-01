# Beltline

Plan factories for Satisfactory, on your own or together with friends. Try it at https://tarow.github.io/beltline/, which is the app without the server.

![A plan as a flowchart, from ore to finished parts](docs/screenshot.png)

- **Plan:** pick what to make, from a part to a power plant, and get every step as a flowchart or as a list to build from.
- **Recipes:** compare the fewest machines with the least raw material, and see what an alternate recipe would save you.
- **Map:** every plan has its own map next to its flowchart and build list. Try out places and nodes there, get the most out of them, and place the plan where it fits to make it a factory.
- **World map:** all factories on one map, with what each one sends to the others and what is short. Select ore nodes to start a factory that makes the most of them.
- **Extend:** change a factory to see what it would take, next to how it is now. Nothing else is affected until you keep the changes.
- **Your save:** import the factories you have already built. The file is read in your browser and never sent anywhere.
- **Worlds:** keep each playthrough apart, with its own plans, unlocked recipes and gear. With only one, you never notice.
- **Share:** send a plan as a link. With the server, you share a whole world and open it on your other devices or work on it live with friends. Nobody needs an account or a name.

## Docker

There are two images. Both run on http://localhost:8080.

| Image                                  | What it is                             |
| -------------------------------------- | -------------------------------------- |
| `ghcr.io/tarow/beltline:latest`        | With the server, to plan together      |
| `ghcr.io/tarow/beltline:latest-static` | Without the server, for planning alone |

Each release also has its own tags, such as `0.1.0` and `0.1.0-static`. `edge` and `edge-static` follow the main branch.

With the server ([compose.yaml](compose.yaml)):

```yaml
services:
  planner:
    image: ghcr.io/tarow/beltline:latest
    environment:
      SHARE_PASSWORD: ${SHARE_PASSWORD} # at least 8 characters, set it in .env
    ports:
      - 127.0.0.1:8080:8080
    volumes:
      - planner-data:/data

volumes:
  planner-data:
```

Only whoever shares a world needs the password. Everyone else, and your other devices, join with its invite link.

Without the server ([compose.static.yaml](compose.static.yaml)):

```yaml
services:
  planner:
    image: ghcr.io/tarow/beltline:latest-static
    ports:
      - 127.0.0.1:8080:8080
```

## Development

Needs Node 22.16 or newer.

```
npm install
npm run dev
```

To build the images yourself: `docker build --target server -t beltline:server .`, and the same with `static`.

## License

[MIT](LICENSE), except for the icons and the map, which belong to Coffee Stain Studios. Fan-made, not affiliated with them.
