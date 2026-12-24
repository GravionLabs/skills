### Performance

Every value names what was measured, the data size, the machine and the number of runs.

Check, with the evidence to give:

- Start time until the program is usable: command and measured time.
- Duration of the main operations or requests: command and measured values (median and slowest).
- Memory and CPU under the main operation: tool and measured values.
- Calls repeated per item (queries, requests, file reads): file and symbol of the loop, or a trace with the count.
- Data loaded whole that grows without limit (no paging, stream or index): file and symbol, or query plan.
- Size of what is shipped (bundle, binary, image): build command and size.
- Blocking work on a UI or request thread: file and symbol.

Severity:

- High: a main task fails, times out or becomes unusable at the expected data size.
- Medium: a delay the user notices, or a cost that grows faster than the data.
- Low: a measurable waste that nobody notices.

Needs a running application: start time, durations, memory, CPU and traces. Loops, loading without limit and blocking calls can be read in the source.
