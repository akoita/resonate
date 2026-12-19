"""Keep Dependency Train publication scoped to its dedicated GitHub App."""

from pathlib import Path
import re
import unittest


WORKFLOW = Path(__file__).resolve().parents[2] / "workflows/dependency-train.yml"
MERGIFY = Path(__file__).resolve().parents[3] / ".mergify.yml"


class DependencyTrainAuthTests(unittest.TestCase):
    def test_rebuild_uses_a_pinned_github_app_token(self):
        text = WORKFLOW.read_text(encoding="utf-8")

        self.assertRegex(
            text,
            r"uses: actions/create-github-app-token@[0-9a-f]{40} # v\d+\.\d+\.\d+",
        )
        self.assertIn("app-id: ${{ secrets.DEPENDENCY_TRAIN_APP_ID }}", text)
        self.assertIn(
            "private-key: ${{ secrets.DEPENDENCY_TRAIN_APP_PRIVATE_KEY }}",
            text,
        )
        self.assertIn("permission-contents: write", text)
        self.assertIn("permission-pull-requests: write", text)

    def test_rebuild_never_falls_back_to_the_default_workflow_token(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        rebuild = text.split("  report-failure:", maxsplit=1)[0]

        app_token = "${{ steps.dependency-train-token.outputs.token }}"
        self.assertEqual(rebuild.count(f"GH_TOKEN: {app_token}"), 2)
        self.assertNotIn("GH_TOKEN: ${{ github.token }}", rebuild)

    def test_app_token_is_not_persisted_by_checkout(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        rebuild = text.split("  report-failure:", maxsplit=1)[0]

        self.assertRegex(rebuild, re.compile(r"persist-credentials:\s+false"))

    def test_merged_train_pushes_trigger_a_close_only_run(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        rebuild = text.split("  report-failure:", maxsplit=1)[0]

        self.assertRegex(rebuild, re.compile(r"\n  push:\n    branches: \[main\]\n"))
        job_condition = rebuild.split("  rebuild:", maxsplit=1)[1].split("runs-on:", maxsplit=1)[0]
        self.assertIn("github.event_name != 'push'", job_condition)
        self.assertIn("'chore(deps): consolidate Dependabot updates'", job_condition)
        self.assertIn("--close-superseded-only", rebuild)
        self.assertIn("EVENT_NAME: ${{ github.event_name }}", rebuild)

    def test_train_runs_daily(self):
        text = WORKFLOW.read_text(encoding="utf-8")

        self.assertIn('- cron: "15 6 * * *"', text)

    def test_only_the_green_app_authored_train_is_auto_queued(self):
        # Plain text on purpose: CI runs these tests on the runner's bare
        # python3, without PyYAML.
        text = MERGIFY.read_text(encoding="utf-8")
        rule = text.split("  - name: queue the green dependency train\n", maxsplit=1)[1]
        rule = rule.split("\n\n", maxsplit=1)[0]
        lines = rule.splitlines()

        for condition in (
            "      - base = main",
            "      - head = automation/dependency-train",
            "      - author = resonate-dependency-train[bot]",
            # Quoted, or YAML reads the ": " as a mapping and Mergify rejects it.
            '      - "title = chore(deps): consolidate Dependabot updates"',
            "      - -draft",
            "      - -conflict",
            '      - "-check-failure~=^(?!@mergify/|Rule: )"',
            '      - "check-success = Detect Changes"',
            '      - "check-success = Lint"',
        ):
            self.assertIn(condition, lines)
        for required in ("Backend Tests", "Build", "E2E Tests", "Smart Contract Tests"):
            self.assertIn(
                f'      - or:\n          - "check-success = {required}"\n'
                f'          - "check-skipped = {required}"\n',
                rule,
            )
        self.assertIn(
            '      - or:\n          - "check-success = Desktop Package Smoke (macos-latest, desktop-mac-unpacked)"\n',
            rule,
        )
        # Mergify's own queue check is in progress while queued, so a pending
        # count would never reach zero and the entry would time out.
        self.assertNotIn("#check-pending", rule)
        self.assertNotIn("#check-failure", rule)
        self.assertIn("      queue:\n        name: dependency-train", rule)

        queue = text.split("  - name: dependency-train\n", maxsplit=1)[1].split("\n\n", maxsplit=1)[0]
        self.assertIn("    update_method: merge", queue.splitlines())

if __name__ == "__main__":
    unittest.main()
