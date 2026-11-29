<img src="assets/icon.svg" width="64" height="64" alt="">

# toolbox

Created in [T3 Code](https://t3.codes).

## Continuous integration

Use Node.js 24. Run the same checks as GitHub Actions before opening a pull request.

```sh
npm ci
npm run test:unit
npm run typecheck
npm run build
npm run test:smoke
```

Unit tests cover URL imports, search, offline storage and sync, sharing, feed data, and enrichment. Smoke tests start the production build and check the main pages, PWA assets, guest session, and route access controls. They use no production credentials. Add a regression test when changing a user workflow or access rule.

GitHub requires the Verify Toolbox check before a pull request can merge to `main`. Railway deploys `main`. The deployment smoke workflow waits for production to report the deployed commit, then runs the same HTTP checks against it.
