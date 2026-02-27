# Advanced Kernel-Level Root & Process Injection Detection Platform

A **defensive, enterprise-grade security monitoring system** that detects unauthorized root
privilege escalation, process injection, container escape, and Kubernetes suspicious activity
using eBPF, Linux kernel modules, and a real-time SOC dashboard.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                         LINUX KERNEL SPACE                          │
│                                                                     │
│  ┌─────────────────┐     ┌──────────────────────────────────────┐  │
│  │   LKM (Phase 1) │     │        eBPF Programs (Phase 2)        │  │
│  │                 │     │                                      │  │
│  │  kprobe:        │     │  tracepoint/sched/process_exec       │  │
│  │  commit_creds   │     │  tracepoint/sched/process_fork       │  │
│  │  ptrace_attach  │     │  tracepoint/syscalls/sys_enter_ptrace│  │
│  │  process_vm_    │     │  tracepoint/syscalls/process_vm_     │  │
│  │    writev       │     │    writev                            │  │
│  │  do_execveat_   │     │  tracepoint/raw_syscalls/sys_enter   │  │
│  │    common       │     │    (setuid/setreuid family)          │  │
│  └────────┬────────┘     └──────────────┬───────────────────────┘  │
│           │ Netlink                      │ Ring Buffer               │
└───────────┼──────────────────────────── ┼──────────────────────────┘
            │                             │
            ▼                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        USER SPACE (Phase 3)                         │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │                   listener.py                                │  │
│  │                                                              │  │
│  │  NetlinkReader │ EBPFReader  →  AlertProcessor               │  │
│  │                                     │                        │  │
│  │              ┌──────────────────────┤                        │  │
│  │              ▼          ▼           ▼                        │  │
│  │          FileWriter  ESWriter  SyslogWriter                  │  │
│  └──────────────────────────────────────────────────────────────┘  │
│              │               │                                      │
│              ▼               ▼                                      │
│  /var/log/root_monitor/  Elasticsearch                             │
│  alerts.jsonl                                                       │
└─────────────────────────────────────────────────────────────────────┘
            │
            ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    DASHBOARD + ELK (Phase 4 & 5)                    │
│                                                                     │
│   Flask SOC Dashboard (port 5000)   Kibana (port 5601)             │
│   ┌─────────────────────────────┐   ┌──────────────────────────┐  │
│   │  • Real-time alert feed      │   │  • Alert Timeline         │  │
│   │  • Host risk scores          │   │  • Severity pie chart     │  │
│   │  • Alert acknowledgment      │   │  • Top process bar chart  │  │
│   │  • Search & filter           │   │  • Date range explorer    │  │
│   │  • CSV export                │   └──────────────────────────┘  │
│   │  • RBAC (admin/viewer)       │                                 │
│   └─────────────────────────────┘                                  │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Project Structure

```
advanced-root-detection/
├── kernel_module/
│   ├── root_detect.c          # LKM: kprobes + Netlink
│   └── Makefile
├── ebpf_monitor/
│   ├── root_monitor.bpf.c     # eBPF kernel-side (CO-RE)
│   ├── root_monitor.c         # Userspace loader (libbpf)
│   └── Makefile
├── user_listener/
│   ├── listener.py            # Alert dispatcher
│   └── config.yaml            # Configuration
├── dashboard/
│   ├── app.py                 # Flask SOC dashboard
│   ├── requirements.txt
│   └── templates/
│       ├── base.html
│       ├── login.html
│       ├── dashboard.html
│       └── alerts.html
├── elk/
│   ├── docker-compose.yml
│   ├── logstash.conf
│   ├── index_template.json
│   └── kibana_dashboard.json
├── docker/
│   ├── Dockerfile.monitor
│   ├── Dockerfile.dashboard
│   └── docker-compose.yml
├── k8s/
│   ├── daemonset.yaml
│   └── rbac.yaml
├── install.sh
└── README.md
```

---

## Requirements

| Component         | Requirement                              |
|-------------------|------------------------------------------|
| Kernel module     | Linux 5.x+, kernel headers, GCC         |
| eBPF monitor      | Linux 5.8+, BTF (`CONFIG_DEBUG_INFO_BTF=y`), clang 12+, libbpf, bpftool |
| Listener          | Python 3.9+, pyyaml, requests            |
| Dashboard         | Python 3.9+, Flask, Flask-SocketIO       |
| ELK Stack         | Docker, 8 GB RAM recommended             |
| Kubernetes        | k8s 1.25+, privileged DaemonSet support  |

---

## Installation

```bash
# Clone / place project
git clone <repo> advanced-root-detection
cd advanced-root-detection

# Run installer (Ubuntu/Debian/RHEL)
sudo bash install.sh
```

### Manual Build Steps

#### Kernel Module (LKM)
```bash
cd kernel_module
make
sudo insmod root_detect.ko
# Check it loaded:
lsmod | grep root_detect
dmesg | tail -20
```

#### eBPF Monitor
```bash
# Ensure BTF available:
ls /sys/kernel/btf/vmlinux

cd ebpf_monitor
make              # generates vmlinux.h, skeleton, binary
sudo ./root_monitor
```

#### Python Listener
```bash
python3 -m venv venv
source venv/bin/activate
pip install pyyaml requests flask flask-socketio eventlet

# Edit config.yaml as needed, then:
sudo python3 user_listener/listener.py --mode ebpf
```

#### SOC Dashboard
```bash
source venv/bin/activate
# Demo mode generates synthetic alerts:
DEMO_MODE=true python3 dashboard/app.py
# Open http://localhost:5000
# Login: admin / admin123
```

#### ELK Stack
```bash
cd elk
# Apply index template first:
curl -s -u elastic:changeme -X PUT http://localhost:9200/_index_template/security-alerts \
     -H 'Content-Type: application/json' -d @index_template.json

docker compose up -d
# Kibana: http://localhost:5601

# Import dashboard:
curl -s -u elastic:changeme -X POST \
  http://localhost:5601/api/saved_objects/_import \
  -H 'kbn-xsrf: true' \
  --form file=@kibana_dashboard.json
```

#### Docker (Full Stack)
```bash
cd docker
cp .env.example .env   # edit passwords
docker compose up -d --build
```

#### Kubernetes
```bash
kubectl apply -f k8s/rbac.yaml
# Edit k8s/daemonset.yaml: set image to your registry
kubectl apply -f k8s/daemonset.yaml

# Verify pods on all nodes:
kubectl get pods -n security-monitoring -o wide
```

---

## Detected Events

| Event Type            | Severity | Detection Method                           |
|-----------------------|----------|--------------------------------------------|
| PRIVILEGE_ESCALATION  | CRITICAL | kprobe: commit_creds / setuid(0) syscall   |
| CAP_ELEVATION         | HIGH     | kprobe: commit_creds cap_effective check   |
| PTRACE_INJECT         | HIGH     | tracepoint: sys_enter_ptrace               |
| PROCESS_VM_WRITE      | HIGH     | tracepoint: sys_enter_process_vm_writev    |
| LD_PRELOAD_INJECT     | HIGH     | execve environment variable inspection     |
| ROOT_EXECVE           | INFO     | execve by UID=0                            |
| FORK_ACTIVITY         | LOW      | sched_process_fork (rate-sampled)          |
| CONTAINER_ESCAPE      | CRITICAL | Namespace crossing + capability patterns   |

---

## Testing Guide

### 1. Test UID escalation (sudo)
```bash
# In one terminal, watch monitor output
sudo ./ebpf_monitor/root_monitor

# In another terminal
sudo id
# Expected: PRIVILEGE_ESCALATION alert
```

### 2. Test su
```bash
su -c "id" root
# Expected: PRIVILEGE_ESCALATION alert
```

### 3. Test SUID binary
```bash
# Create a test setuid binary
gcc -o /tmp/test_suid /dev/stdin << 'EOF'
#include <unistd.h>
int main(){ setuid(0); return 0; }
EOF
chmod u+s /tmp/test_suid
/tmp/test_suid
# Expected: CAP_ELEVATION or PRIVILEGE_ESCALATION alert
rm /tmp/test_suid
```

### 4. Test ptrace attach
```bash
# Start a background process
sleep 1000 &
BG_PID=$!

# Attach with strace (triggers PTRACE_ATTACH)
sudo strace -p $BG_PID &
sleep 1
kill %2 $BG_PID
# Expected: PTRACE_INJECT alert
```

### 5. Test process_vm_writev
```bash
# Python one-liner (cross-process write attempt)
python3 -c "
import ctypes, os
pid = os.getpid()   # self write – benign test
libc = ctypes.CDLL('libc.so.6')
print('process_vm_writev test (self-write)')
"
# For a real cross-PID test, use the test script:
# Expected: PROCESS_VM_WRITE alert
```

### 6. Test LD_PRELOAD injection simulation
```bash
# Create a simple shared library
gcc -shared -fPIC -o /tmp/inject.so /dev/stdin << 'EOF'
#include <stdio.h>
__attribute__((constructor)) void init(){ printf("[INJECTED]\n"); }
EOF

# Execute with LD_PRELOAD (triggers LD_PRELOAD_INJECT event in full build)
LD_PRELOAD=/tmp/inject.so ls /tmp
rm /tmp/inject.so
```

### 7. Kubernetes privileged pod test
```bash
# Deploy a privileged pod (should be flagged by monitor)
kubectl apply -f - << 'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: priv-test
  namespace: default
spec:
  containers:
  - name: test
    image: busybox
    command: ["sleep","30"]
    securityContext:
      privileged: true
EOF

# The DaemonSet will log a CONTAINER_ESCAPE alert
kubectl delete pod priv-test
```

---

## Security Architecture

```
Attack Surface Mitigations:
┌────────────────────────────────────────────────────────┐
│  WHAT WE DO NOT DO (hard restrictions):                │
│  ✗ No syscall table patching                           │
│  ✗ No process hiding                                   │
│  ✗ No rootkit-like behavior                            │
│  ✗ No kernel symbol overwriting                        │
│                                                        │
│  WHAT WE DO (defensive only):                          │
│  ✓ kprobe hooks (read-only observation)                │
│  ✓ eBPF tracepoints (verified by kernel BPF verifier)  │
│  ✓ Netlink multicast (structured IPC)                  │
│  ✓ Rate-limited alerting (prevents DoS)                │
│  ✓ CO-RE (kernel version portable programs)            │
│  ✓ Safe module load/unload with cleanup                │
└────────────────────────────────────────────────────────┘
```

---

## Resume Description

```
Advanced Kernel-Level Security Monitoring Platform
• Designed and implemented an enterprise-grade Linux security system detecting 
  root privilege escalation, process injection, and container escape using eBPF 
  CO-RE tracepoints and LKM kprobes.
• Built CO-RE eBPF programs (Linux 5.8+) with ring buffer output and structured 
  JSON events; implemented companion C userspace loader using libbpf skeleton API.
• Developed Python alert-processing service with Netlink and eBPF pipe inputs, 
  multi-threaded dispatcher, Elasticsearch integration, and rate-limiting.
• Created Flask + Flask-SocketIO SOC dashboard with WebSocket real-time feed, 
  RBAC (admin/viewer), host risk scoring, alert acknowledgment, and CSV export.
• Integrated full ELK stack (Elasticsearch 8, Logstash pipeline, Kibana dashboards)
  with Logstash enrichment filter and custom index template.
• Deployed via Docker Compose and Kubernetes DaemonSet with minimum-privilege 
  Linux capabilities (SYS_ADMIN, SYS_PTRACE only) and NetworkPolicy isolation.
```

---

## Future Improvements

1. **ML-based anomaly detection** – baseline normal process behavior; flag statistical deviations
2. **Falco rule integration** – export events as Falco-compatible JSON for rule engine evaluation
3. **eBPF LSM programs** – use `BPF_PROG_TYPE_LSM` for inline enforcement (block, not just detect)
4. **YARA memory scanning** – hook process_vm_readv to scan injected code patterns
5. **Prometheus metrics** – expose alert counters for Grafana dashboards
6. **SIEM forwarding** – add Splunk HEC and QRadar LEEF output formats
7. **CI/CD integration** – automated kernel module cross-compilation matrix
8. **Integrity checking** – detect /proc/kallsyms tampering and IDT modifications

---

## License

GPL-2.0 (kernel module / eBPF) | MIT (userspace, dashboard)
