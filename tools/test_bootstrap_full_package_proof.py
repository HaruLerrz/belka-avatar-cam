"""Small process-lifecycle mocks: no executable, GUI, package or data is opened."""
import importlib.util
from pathlib import Path
import subprocess
import unittest
from unittest.mock import Mock, patch

SPEC = importlib.util.spec_from_file_location('belka_full_proof_lifecycle', Path(__file__).with_name('bootstrap-full-package-proof.py'))
proof = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(proof)


class OwnedProofLifecycleTests(unittest.TestCase):
    def setup_mocks(self):
        job = Mock(gate_name='Local\\BelkaBootstrapProof-' + 'a' * 32)
        job.wait_empty.return_value = True
        process = Mock(returncode=0)
        process.poll.return_value = 0
        process.communicate.return_value = ('{"eventType":"result","status":"PASS"}\n', '')
        return job, process

    def execute(self, job, process):
        with patch.object(proof, 'OwnedProcessJob', return_value=job), patch.object(proof.subprocess, 'Popen', return_value=process):
            return proof.run(Path('owned-runner.exe'), [], 1)

    def test_normal_exit_requires_empty_owned_job(self):
        job, process = self.setup_mocks()
        result = self.execute(job, process)
        self.assertTrue(result['ownedProcessTreeExitConfirmed'])
        self.assertEqual(result['exitCode'], 0)
        job.assign_and_release.assert_called_once_with(process)
        job.stop.assert_not_called()
        job.close.assert_called_once()

    def test_timeout_terminates_the_job_and_waits_for_its_tree(self):
        job, process = self.setup_mocks()
        process.communicate.side_effect = [subprocess.TimeoutExpired('owned-runner', 1), ('', '')]
        result = self.execute(job, process)
        self.assertEqual(result['exitCode'], -1)
        self.assertTrue(result['ownedProcessTreeExitConfirmed'])
        job.stop.assert_called_once()
        job.wait_empty.assert_called_once_with(5)
        job.close.assert_called_once()

    def test_unconfirmed_timeout_remains_failure_and_preserves_files(self):
        job, process = self.setup_mocks()
        process.communicate.side_effect = [subprocess.TimeoutExpired('owned-runner', 1), subprocess.TimeoutExpired('owned-runner', 10)]
        process.poll.return_value = None
        job.stop.side_effect = OSError('termination denied')
        job.wait_empty.return_value = False
        result = self.execute(job, process)
        self.assertEqual(result['exitCode'], -1)
        self.assertFalse(result['ownedProcessTreeExitConfirmed'])
        self.assertIn('preserved', result['stderr'])
        process.kill.assert_called_once()
        process.wait.assert_called_once_with(timeout=5)
        job.close.assert_called_once()

    def test_leftover_descendant_cannot_be_reported_as_normal_success(self):
        job, process = self.setup_mocks()
        job.wait_empty.side_effect = [False, True]
        result = self.execute(job, process)
        self.assertEqual(result['exitCode'], -1)
        job.stop.assert_called_once()
        self.assertTrue(result['ownedProcessTreeExitConfirmed'])

    def test_assignment_failure_kills_the_gated_runner(self):
        job, process = self.setup_mocks()
        job.assign_and_release.side_effect = OSError('cannot assign owned job')
        process.poll.return_value = None
        with self.assertRaises(OSError):
            self.execute(job, process)
        process.kill.assert_called_once()
        process.wait.assert_called_once_with(timeout=5)
        job.close.assert_called_once()


if __name__ == '__main__':
    unittest.main()
