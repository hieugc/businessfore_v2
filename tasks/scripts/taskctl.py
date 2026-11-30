#!/usr/bin/env python3
"""Persistent task state in tasks/tasks.json (committed alongside source)."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATH = ROOT / 'tasks' / 'tasks.json'
VALID = ('TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE')


def load():
    return json.loads(PATH.read_text(encoding='utf-8'))


def find_task(data, task_id):
    return next((x for x in data['tasks'] if x['id'] == task_id), None)


def set_status(data, task_id, status):
    task = find_task(data, task_id)
    if task is None:
        raise ValueError(f'Task not found: {task_id}')
    if status not in VALID:
        raise ValueError(f'Invalid status: {status}')
    if status == 'DONE':
        unfinished = [x for x in task.get('depends_on', []) if not (find_task(data, x) and find_task(data, x)['status'] == 'DONE')]
        if unfinished:
            raise ValueError('Dependencies not DONE: ' + ', '.join(unfinished))
    task['status'] = status


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest='command', required=True)
    sub.add_parser('summary')
    listing = sub.add_parser('list'); listing.add_argument('--phase')
    setting = sub.add_parser('set'); setting.add_argument('task_id'); setting.add_argument('status', choices=VALID)
    show = sub.add_parser('show'); show.add_argument('task_id')
    args = parser.parse_args()
    data = load()
    if args.command == 'summary':
        counts = {s: sum(1 for t in data['tasks'] if t['status'] == s) for s in VALID}
        print(f"Total: {len(data['tasks'])} | " + ' | '.join(f'{s}: {n}' for s, n in counts.items()))
    if args.command == 'list':
        for task in data['tasks']:
            if not args.phase or task['phase'] == args.phase:
                print(f"{task['id']:9} {task['status']:11} {task['title']}")
    if args.command == 'show':
        task = find_task(data, args.task_id)
        if task is None: raise ValueError('Task not found')
        print(json.dumps(task, indent=2, ensure_ascii=False))
    if args.command == 'set':
        set_status(data, args.task_id, args.status)
        PATH.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        print(f'{args.task_id} → {args.status}')


if __name__ == '__main__':
    try:
        main()
    except ValueError as error:
        raise SystemExit(str(error))
