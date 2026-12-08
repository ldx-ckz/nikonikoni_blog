---
title: 从策略梯度到PPO
image: /assets/post-card/post-card-28-v20260819.jpg
cardImagePosition: center 40%
published: 2026-12-08
description: 从 REINFORCE 的梯度估计出发，推导自然策略梯度与 TRPO 的更新步，再用 PPO 的裁剪目标、KL 惩罚和优势估计推导PPO的一次完整更新。
tags:
  - RL
  - PPO
category: RL
section: notes
author: nikonikoni
---

## 策略梯度与自然策略梯度

### 策略梯度的目标

#### 平均状态值

将策略写成参数 $\theta$ 的函数，就可以把优化策略变成一个标量优化问题。〔[1](#ref-1)〕

$$
\pi_\theta(a\mid s)
=\frac{\exp\phi_\theta(s,a)}
       {\sum_{a'\in\mathcal A}\exp\phi_\theta(s,a')},
\qquad
\theta^\star\in\arg\max_\theta J(\theta).
$$

其中，$s\in\mathcal S$ 为状态，$a\in\mathcal A$ 为动作，$\theta\in\mathbb R^p$ 为策略的 $p$ 个参数。$\phi_\theta(s,a)$ 是动作分数，$\pi_\theta(a\mid s)$ 是选中它的概率，$J$ 是评价整条策略的目标。下文简记 $\pi=\pi_\theta$。

$$
G_t=\sum_{j=0}^\infty\gamma^jR_{t+j+1},\qquad
V_\pi(s)=\mathbb E_\pi[G_t\mid S_t=s],\qquad
Q_\pi(s,a)=\mathbb E_\pi[G_t\mid S_t=s,A_t=a].
$$

其中，$S_t,A_t$ 为时刻 $t$ 的状态与动作，$R_{t+1}$ 是随后收到的奖励，$\gamma\in(0,1)$ 为折扣因子。$G_t$ 为回报，$V_\pi$ 为状态值，$Q_\pi$ 为动作值。约定奖励有界，回合终止后的奖励为零。

$$
\bar V_{\pi,d}
=\sum_{s\in\mathcal S}d(s)V_\pi(s)
=\mathbb E_{S\sim d}[V_\pi(S)]
=d^\top V_\pi,\qquad
d(s)\ge0,\quad\sum_s d(s)=1 .
$$

其中，$d=(d(s))_{s\in\mathcal S}$ 与 $V_\pi=(V_\pi(s))_{s\in\mathcal S}$ 均为 $|\mathcal S|$ 维列向量。$d$ 有两种取法：

**固定初始分布 $d_0$。** 令 $S_0\sim d_0$，则
$$
J_{d_0}(\theta)=d_0^\top V_\pi
=\lim_{n\to\infty}\mathbb E_{\pi,d_0}\!\left[\sum_{t=0}^{n-1}\gamma^tR_{t+1}\right]
=\mathbb E_{\pi,d_0}[G_0].
$$

其中，$d_0$ 由任务指定，与 $\theta$ 无关；例如 $d_0(s)=1/|\mathcal S|$ 表示均匀选取起点。

**策略的平稳分布 $d_\pi$。** 对有限遍历马尔可夫链，

$$
P_\pi(s,s')=\sum_a\pi(a\mid s)P(s'\mid s,a),\qquad
d_\pi^\top P_\pi=d_\pi^\top,\qquad
\bar V_\pi=d_\pi^\top V_\pi .
$$

其中，$P(s'\mid s,a)$ 为环境转移概率，$P_\pi$ 为策略诱导的转移矩阵。若当前状态服从 $d_\pi$，走一步后仍服从 $d_\pi$。

#### 平均奖励

先在同一状态内对动作取平均，再对平稳状态取平均。〔[1](#ref-1)〕

$$
\begin{aligned}
r(s,a)&=\mathbb E[R_{t+1}\mid S_t=s,A_t=a],\\
r_\pi(s)&=\sum_a\pi(a\mid s)r(s,a),\\
\bar r_\pi
&=\sum_s d_\pi(s)r_\pi(s)
=\mathbb E_{S\sim d_\pi}[r_\pi(S)]=d_\pi^\top r_\pi\\
&=\lim_{n\to\infty}\frac1n
  \mathbb E_\pi\!\left[\sum_{t=0}^{n-1}R_{t+1}\right].
\end{aligned}
$$

其中，$r(s,a)$、$r_\pi(s)$ 分别是给定状态动作、仅给定状态的期望单步奖励；$r_\pi=(r_\pi(s))_{s\in\mathcal S}$ 为列向量，$\bar r_\pi$ 为长期每步平均奖励。

$$
\begin{aligned}
V_\pi&=r_\pi+\gamma P_\pi V_\pi,\\
d_\pi^\top V_\pi
&=d_\pi^\top r_\pi+\gamma\underbrace{d_\pi^\top P_\pi}_{d_\pi^\top}V_\pi,\\
\bar V_\pi&=\bar r_\pi+\gamma\bar V_\pi
\quad\Longrightarrow\quad
\boxed{\bar r_\pi=(1-\gamma)\bar V_\pi}.
\end{aligned}
$$

这里 $\bar V_\pi$ 采用同一策略的平稳分布加权。因为 $1-\gamma>0$，最大化 $\bar V_\pi$ 与最大化 $\bar r_\pi$ 等价。

### 从策略梯度到 REINFORCE

#### 策略梯度定理

从贝尔曼方程展开。〔[1](#ref-1)〕

$$
\begin{aligned}
V_\pi(s)&=\sum_a\pi_\theta(a\mid s)Q_\pi(s,a),\\
Q_\pi(s,a)&=r(s,a)+\gamma\sum_{s'}P(s'\mid s,a)V_\pi(s'),\\
\nabla V_\pi(s)&=
\underbrace{\sum_a\nabla\pi_\theta(a\mid s)Q_\pi(s,a)}_{u_\theta(s)}
+\gamma\sum_{s'}P_\pi(s,s')\nabla V_\pi(s').
\end{aligned}
$$

其中，$\nabla=\nabla_\theta$；$u_\theta(s)$ 是对当前一步的动作概率求导得到的项。最后一项把后续决策对价值的影响传到下一状态。

$$
\begin{aligned}
\nabla J_{d_0}
&=\sum_{t\ge0}\gamma^t\sum_s\Pr_{\pi,d_0}(S_t=s)\,u_\theta(s),\\
\rho_\pi(s)&=\sum_{t\ge0}\gamma^t\Pr_{\pi,d_0}(S_t=s),\qquad
\eta_\pi(s)=(1-\gamma)\rho_\pi(s),\qquad \sum_s\eta_\pi(s)=1.
\end{aligned}
$$

其中，$\rho_\pi(s)$ 为从 $d_0$ 出发的折扣访问次数，$\eta_\pi$ 为归一化后的分布。若 $d_0=d_\pi$，则 $\eta_\pi=d_\pi$。

$$
\begin{aligned}
J(\theta)&=(1-\gamma)J_{d_0}(\theta),\\
\nabla J(\theta)
 &=\sum_s\eta_\pi(s)\sum_a\nabla\pi_\theta(a\mid s)\,Q_\pi(s,a)\\
 &=\sum_s\eta_\pi(s)\sum_a\pi_\theta(a\mid s)
     \frac{\nabla\pi_\theta(a\mid s)}{\pi_\theta(a\mid s)}\,Q_\pi(s,a)\\
 &=\boxed{\mathbb E_{S\sim\eta_\pi,\,A\sim\pi_\theta(\cdot\mid S)}
     [\psi_\theta(S,A)Q_\pi(S,A)]},\qquad
 \psi_\theta(s,a)=\nabla_\theta\log\pi_\theta(a\mid s).
\end{aligned}
$$

其中，$\psi_\theta$ 为对数策略梯度。

#### 随机梯度

期望梯度难以计算，考虑随机梯度上升。〔[1](#ref-1)〕

$$
\begin{aligned}
\theta^+&=\theta+\alpha\,\mathbb E[\psi_\theta(S,A)Q_\pi(S,A)]
&&\text{（期望更新）},\\
\Delta\theta
&=\alpha\,\psi_\theta(s_t,a_t)Q_\pi(s_t,a_t)
=\alpha\underbrace{\frac{Q_\pi(s_t,a_t)}{\pi_\theta(a_t\mid s_t)}}_{\beta_t}
   \nabla_\theta\pi_\theta(a_t\mid s_t)
&&\text{（单样本更新）}.
\end{aligned}
$$

其中，$\theta^+$ 为更新后参数，$\alpha>0$ 为学习率，$(s_t,a_t)$ 为采样对，$\beta_t$ 为标量权重。$\pi_\theta(a_t\mid s_t)>0$，故 $\beta_t$ 与 $Q_\pi(s_t,a_t)$ 同号。

$$
\pi_{\theta+\Delta\theta}(a_t\mid s_t)-\pi_\theta(a_t\mid s_t)
=\alpha\beta_t\|\nabla_\theta\pi_\theta(a_t\mid s_t)\|_2^2
+O(\|\Delta\theta\|_2^2).
$$

由此可见，对单个样本，若梯度非零且步长足够小，$\beta_t>0$ 使该动作概率上升，$\beta_t<0$ 使其下降。

#### REINFORCE 算法

REINFORCE 用实际得到的回报，给所选动作的对数概率梯度加权。〔[2](#ref-2)〕

$$
\tau=(s_0,a_0,r_1,\ldots,s_{T-1},a_{T-1},r_T,s_T),\qquad
G_T=0,\qquad
G_t=\sum_{j=t+1}^{T}\gamma^{j-t-1}r_j=r_{t+1}+\gamma G_{t+1}.
$$

其中，$\tau$ 是当前策略生成的完整回合，$T$ 为终止时刻，$r_j$ 是第 $j$ 个实际奖励。

$$
\mathbb E_\pi[G_t\mid S_t=s,A_t=a]=Q_\pi(s,a),
\qquad
\Delta\theta_t=\alpha\,G_t\,\nabla_\theta\log\pi_\theta(a_t\mid s_t).
$$

其中，$\Delta\theta_t$ 是**单个时间步**的更新量。对 $t=0,\ldots,T-1$ 依次令 $\theta\leftarrow\theta+\Delta\theta_t$。

**每回合的算法。** 初始化 $\theta_0$、$\gamma\in(0,1)$、$\alpha>0$。第 $k$ 回合用 $\pi_{\theta_k}$ 采样，算出各步 $G_t$；若目标是从回合起点算起的 $J_{d_0}$，则整回合的更新为
$$
\widehat g_{\tau_k}
=\sum_{t=0}^{T-1}\gamma^t G_t\,\psi_{\theta_k}(s_t,a_t),
\qquad
\theta_{k+1}=\theta_k+\alpha\,\widehat g_{\tau_k}.
$$

#### 优势函数

给每个状态选一个与当前动作无关的基线。〔[2](#ref-2)〕

$$
\begin{aligned}
\mathbb E_{a\sim\pi(\cdot\mid s)}[\psi_\theta(s,a)b(s)]
 &=b(s)\sum_a\nabla_\theta\pi_\theta(a\mid s)=b(s)\nabla_\theta 1=0,\\
A_\pi(s,a)&=Q_\pi(s,a)-V_\pi(s),\\
\nabla J(\theta)&=\mathbb E[\psi_\theta Q_\pi]
                 =\mathbb E[\psi_\theta A_\pi].
\end{aligned}
$$

其中，$b(s)$ 为状态基线；取 $b=V_\pi$ 得到优势函数 $A_\pi$。$A_\pi(s,a)>0$ 表示动作 $a$ 的预期回报超过策略在该状态的平均水平。在后面的采样更新中，我们用 $\widehat A_t$ 代替动作值。

### 自然策略梯度

#### 策略差异

普通梯度上升中，$\alpha$ 太小会使进展缓慢，太大则可能一步越过回报较高的区域。先考虑直接限制参数步长：

$$
\Delta_{\mathrm{E}}^\star\in
\arg\max_{\|\Delta\|_2\le\varepsilon}J(\theta_k+\Delta),
\qquad
\arg\max_{\|\Delta\|_2\le\varepsilon}g_k^\top\Delta
=\varepsilon\frac{g_k}{\|g_k\|_2}\quad(g_k\ne0).
$$

其中，$\Delta=\theta-\theta_k$ 为参数增量，$\varepsilon>0$ 为欧氏半径，$g_k=\nabla J(\theta_k)$。右式是左侧目标一阶展开后的解。不同参数对动作概率的影响不同，相等的 $\|\Delta\|_2$ 可能产生迥异的策略变化。考虑限制更新后策略与旧策略的差异。

$$
\begin{aligned}
\bar D_k(\theta)
 &=\mathbb E_{s\sim\mu_k}\!
 \left[\sum_a\pi_k(a\mid s)\log\frac{\pi_k(a\mid s)}{\pi_\theta(a\mid s)}\right],\\
\max_\Delta\quad &J(\theta_k+\Delta)
\qquad\text{s.t.}\quad \bar D_k(\theta_k+\Delta)\le\delta .
\end{aligned}
$$

其中，$\pi_k=\pi_{\theta_k}$ 为旧策略，$\mu_k$ 为固定的旧策略状态权重，$\bar D_k$ 为从旧策略到候选策略的平均 KL 散度，$\delta>0$ 为预算。

#### KL 散度的近似

多个状态各有一个动作分布，对它们的 Fisher 信息矩阵按状态加权，就得到策略的局部度量。〔[3](#ref-3)〕

$$
\begin{aligned}
\bar D_k(\theta_k)&=0,\qquad
\nabla\bar D_k(\theta_k)=-\mathbb E_k[\psi_k]=0,\\
F_k:=\nabla^2\bar D_k(\theta_k)
 &=-\mathbb E_k\!\left[\left.\nabla_\theta^2\log\pi_\theta(a\mid s)\right|_{\theta_k}\right]
 =\mathbb E_k[\psi_k\psi_k^\top],\\
\bar D_k(\theta_k+\Delta)
 &=\tfrac12\Delta^\top F_k\Delta+o(\|\Delta\|_2^2).
\end{aligned}
$$

其中，$\mathbb E_k$ 对 $s\sim\mu_k,\ a\sim\pi_k(\cdot\mid s)$ 取期望，$\psi_k=\nabla_\theta\log\pi_\theta(a\mid s)|_{\theta_k}$。$F_k$ 为 Fisher 信息矩阵。

#### 自然梯度方向与步长

对回报作一阶展开，对 KL 作二阶展开。〔[3](#ref-3)〕

$$
\begin{aligned}
J(\theta_k+\Delta)&=J(\theta_k)+g_k^\top\Delta+o(\|\Delta\|_2),\\
\max_\Delta\quad &g_k^\top\Delta
\qquad\text{s.t.}\quad\tfrac12\Delta^\top F_k\Delta\le\delta .
\end{aligned}
$$

其中，$g_k^\top\Delta$ 为预测的回报增量，$\tfrac12\Delta^\top F_k\Delta$ 为预测的策略变化。

$$
\begin{aligned}
\mathcal L(\Delta,\lambda)
 &=g_k^\top\Delta-\lambda(\tfrac12\Delta^\top F_k\Delta-\delta),\\
\nabla_\Delta\mathcal L=0
 &\Longrightarrow g_k-\lambda F_k\Delta=0\\
 &\Longrightarrow \Delta=\alpha_k F_k^{-1}g_k,\qquad
 \alpha_k=\lambda^{-1}.
\end{aligned}
$$

其中，$\lambda$ 为拉格朗日乘子。设 $F_k$ 正定且 $g_k\ne0$，最优步位于约束边界，$\lambda>0$。

$$
\begin{aligned}
\tfrac12(\alpha_k F_k^{-1}g_k)^\top F_k(\alpha_k F_k^{-1}g_k)
 &=\tfrac12\alpha_k^2 g_k^\top F_k^{-1}g_k=\delta,\\
\widetilde\nabla J(\theta_k)&=F_k^{-1}g_k,\qquad
\|\widetilde\nabla J(\theta_k)\|_{F_k}^2=g_k^\top F_k^{-1}g_k,\\
\boxed{\Delta^\star
 =\sqrt{\frac{2\delta}{g_k^\top F_k^{-1}g_k}}\;F_k^{-1}g_k}\, .
\end{aligned}
$$

其中，自然梯度 $\widetilde\nabla J$ 给出 Fisher 度量下的最陡上升方向，$g_k^\top F_k^{-1}g_k$给出梯度在Fisher度量下的模长平方。

#### NPG 算法

**① 输入与采样。** 给定初始参数 $\theta_0$、KL 阈值 $\delta$，对 $k=0,1,\ldots$ 重复：
$$
\pi_k=\pi_{\theta_k},\qquad
\mathcal D_k=\{\tau_1,\ldots,\tau_N\},\qquad
\widehat A_{i,t}=G_{i,t}-\widehat V_k(s_{i,t}).
$$

其中，$\mathcal D_k$ 是用当前策略与环境交互得到的 $N$ 条轨迹；$\widehat V_k$ 估计旧策略的状态值，$\widehat A_{i,t}$ 估计第 $i$ 条轨迹第 $t$ 步的优势。

**② 在旧参数处估计梯度与 KL 的 Hessian。**

$$
\begin{aligned}
\widehat{\mathbb E}_k[h]
 &=\frac{1-\gamma}{N}\sum_{i=1}^N\sum_{t=0}^{T_i-1}\gamma^t h_{i,t},\\
\widehat g_k
 &=\left.\widehat{\mathbb E}_k
 [\nabla_\theta\log\pi_\theta(a_{i,t}\mid s_{i,t})\,\widehat A_{i,t}]
 \right|_{\theta=\theta_k},\\
\widehat H_k
 &=\left.\nabla_\theta^2\widehat{\mathbb E}_k
 [D_{\mathrm{KL}}(\pi_k(\cdot\mid s_{i,t})\,\|\,\pi_\theta(\cdot\mid s_{i,t}))]
 \right|_{\theta=\theta_k}.
\end{aligned}
$$

其中，$T_i$ 为第 $i$ 个回合的长度；$\widehat{\mathbb E}_k$ 用完整回合估计折扣状态权重（终止后的梯度与 KL 贡献为零）。$\widehat g_k$ 是策略梯度估计，$\widehat H_k$ 是 Fisher 矩阵估计。

**③ 沿自然梯度更新。**

$$
\boxed{\theta_{k+1}=\theta_k+
\sqrt{\frac{2\delta}{\widehat g_k^\top\widehat H_k^{-1}\widehat g_k}}
\,\widehat H_k^{-1}\widehat g_k}.
$$

## 信赖域策略优化（TRPO）

### 从 NPG 说起

自然策略梯度（NPG）给出了一个更新方向，然而，判断新策略是否值得采用却十分复杂。这就引出了信赖域策略优化（TRPO）。〔[4](#ref-4)〕
$$
J(\pi)=\mathbb E_{\tau\sim\pi}\!\left[\sum_{t=0}^{\infty}\gamma^t r_t\right],
\qquad
g=\left.\nabla_\vartheta J(\pi_\vartheta)\right|_{\vartheta=\theta},
\qquad
J(\pi_{\theta+\Delta})=J(\pi_\theta)+g^\top\Delta+o(\|\Delta\|).
$$

其中，$\tau$ 为轨迹，$r_t$ 为执行第 $t$ 个动作后所得的奖励，$\gamma\in(0,1)$ 为折扣因子。各策略共用初始状态分布 $p_0$，奖励有界。$\theta$ 是旧参数，$\Delta$ 是参数增量，$g$ 是真实回报在旧参数处的梯度。

$$
\max_{\Delta}\ g^\top\Delta
\quad\text{s.t.}\quad \tfrac12\Delta^\top F\Delta\le\delta
\qquad\Longrightarrow\qquad
\Delta_{\mathrm{NPG}}
=\sqrt{\frac{2\delta}{g^\top F^{-1}g}}\,F^{-1}g .
$$

其中，$F$ 是旧策略的 Fisher 信息矩阵，$\delta>0$ 是局部 KL 预算。

### 性能差异引理

记旧策略为 $\pi$，候选策略为 $\pi'$。先固定一个状态动作对。〔[4](#ref-4)〕

$$
\begin{aligned}
Q^\pi(s,a)&=\mathbb E[r_t+\gamma V^\pi(s_{t+1})\mid s_t=s,a_t=a],\\
A^\pi(s,a)&=Q^\pi(s,a)-V^\pi(s)\\
&=\mathbb E[r_t+\gamma V^\pi(s_{t+1})-V^\pi(s_t)\mid s_t=s,a_t=a].
\end{aligned}
$$

其中，$V^\pi$ 是此后按旧策略行动的状态值，$Q^\pi$ 是先选 $a$ 再按旧策略行动的动作值。给定 $(s_t,a_t)$ 后，当步奖励和下一状态的分布由环境决定，所以最后一式也可沿新策略的轨迹取期望。

$$
\begin{aligned}
\sum_{t=0}^{T-1}\gamma^t
 [r_t+\gamma V^\pi(s_{t+1})-V^\pi(s_t)]
&=\sum_{t=0}^{T-1}\gamma^t r_t-V^\pi(s_0)+\gamma^T V^\pi(s_T),\\
\mathbb E_{s_0\sim p_0}[V^\pi(s_0)]&=J(\pi),\qquad
\lim_{T\to\infty}\gamma^T V^\pi(s_T)=0.
\end{aligned}
$$

其中，$T$ 是截断时刻。第一行里，第 $t$ 项的 $+\gamma^{t+1}V^\pi(s_{t+1})$ 与下一项的负项逐项相消。沿 $\pi'$ 取期望并令 $T\to\infty$，得到**性能差异引理**：

$$
\boxed{J(\pi')-J(\pi)
=\mathbb E_{\tau\sim\pi'}\!\left[\sum_{t=0}^\infty\gamma^t A^\pi(s_t,a_t)\right].}
$$

#### 等价形式

$$
\begin{aligned}
\rho_\pi(s)&=\sum_{t=0}^{\infty}\gamma^t\Pr_{\pi,p_0}(s_t=s),
&d_\pi^\gamma(s)&=(1-\gamma)\rho_\pi(s),\\
J(\pi')-J(\pi)
&=\sum_{t\ge0}\gamma^t\sum_s\Pr_{\pi',p_0}(s_t=s)
                   \sum_a\pi'(a\mid s)A^\pi(s,a)\\
&=\sum_s\rho_{\pi'}(s)\,\bar A_\pi^{\pi'}(s),
&\bar A_\pi^{\pi'}(s)&=\sum_a\pi'(a\mid s)A^\pi(s,a).
\end{aligned}
$$

其中，$\rho_\pi$ 是未归一化的折扣访问次数，总和为 $1/(1-\gamma)$；$d_\pi^\gamma$ 是归一化的折扣访问分布。$\bar A_\pi^{\pi'}(s)$ 是候选策略在状态 $s$ 上的平均旧优势。

#### 访问权重

如果各状态的动作可独立指定，性能差异引理就能直接给出策略改进。

$$
a^*(s)\in\arg\max_a Q^\pi(s,a)
\quad\Longrightarrow\quad
A^\pi(s,a^*(s))=\max_a Q^\pi(s,a)-V^\pi(s)\ge0
\quad\Longrightarrow\quad J(\pi_{\mathrm{greedy}})\ge J(\pi).
$$

其中，$\pi_{\mathrm{greedy}}$ 在每个状态选择 $a^*(s)$。但是，神经网络策略共享参数，一次更新可能提高某些状态的期望优势、降低另一些状态的期望优势。此时要判断总增益的正负，就要知道这些状态各占多大权重。

### 替代优势与重要性采样

用已采样的旧策略状态权重 $\rho_\pi$ 代替 $\rho_{\pi'}$，得到**替代优势**。〔[4](#ref-4)〕

$$
\begin{aligned}
\mathcal L_\pi(\pi')&=\sum_s\rho_\pi(s)\sum_a\pi'(a\mid s)A^\pi(s,a),\\
L_\pi(\pi')&=J(\pi)+\mathcal L_\pi(\pi'),\\
J(\pi')-L_\pi(\pi')
&=\sum_s[\rho_{\pi'}(s)-\rho_\pi(s)]\,\bar A_\pi^{\pi'}(s).
\end{aligned}
$$

其中，$\mathcal L_\pi$ 近似**回报增量**， $L_\pi$ 近似**回报本身**。最后一行给出替换状态权重引入的全部误差。

$$
\mathbb E_{x\sim p}[f(x)]
=\mathbb E_{x\sim q}\!\left[\frac{p(x)}{q(x)}f(x)\right],
\qquad
w_{\pi'/\pi}(s,a)=\frac{\pi'(a\mid s)}{\pi(a\mid s)}.
$$

其中，$p$ 是目标分布，$q$ 是采样分布，要求 $p(x)>0$ 时 $q(x)>0$。固定状态 $s$，分别取 $p=\pi'(\cdot\mid s)$、$q=\pi(\cdot\mid s)$；$w_{\pi'/\pi}$ 是动作概率比。由此得出：

$$
\boxed{\mathcal L_\pi(\pi')
=\frac{1}{1-\gamma}
 \mathbb E_{s\sim d_\pi^\gamma,\,a\sim\pi(\cdot\mid s)}
 \!\left[w_{\pi'/\pi}(s,a)\,A^\pi(s,a)\right].}
$$

同一替代目标也可用动作值展开：

$$
\sum_a\pi'(a\mid s) A^\pi(s,a)
=\sum_a\pi'(a\mid s)Q^\pi(s,a)-V^\pi(s).
$$

其中，$V^\pi(s)$ 对候选策略是常数。

#### 旧参数处的梯度

设 $\pi=\pi_{\theta_k}$、$\pi'=\pi_\theta$，把旧策略固定，对候选参数 $\theta$ 求导。〔[4](#ref-4)〕

$$
\bar A_\pi^\pi(s)=\sum_a\pi(a\mid s)Q^\pi(s,a)-V^\pi(s)=0,
\quad
L_\pi(\pi)=J(\pi),\quad
\left.\nabla_\theta L_\pi(\pi_\theta)\right|_{\theta_k}
=\left.\nabla_\theta J(\pi_\theta)\right|_{\theta_k}.
$$

NPG 的更新中采用真实性能函数$J$的一阶近似，而TRPO 的更新中采用代理目标函数$L$的一阶近似，上式说明这两者是相等的。并且，在NPG 中检查候选策略的真实性能，必须要使用候选策略$\pi_{\theta'}\\$​与环境交互，获取新的轨迹；而在TRPO 中，只需要将原状态样本重新输入候选的神经网络，计算$\pi_{\theta'}(a_i\mid s_i)$即可。

### 单调改进

#### 从混合策略到一般策略

保守策略迭代（CPI）先构造一个候选策略，再用混合比例直接控制新旧策略的距离。〔[4](#ref-4)〕

$$
\pi_\lambda=(1-\lambda)\pi+\lambda\pi_{\mathrm{cand}},\qquad
\mathcal L_\pi(\pi_\lambda)=\lambda\mathcal L_\pi(\pi_{\mathrm{cand}}),\qquad
D_{\mathrm{TV}}(\pi_\lambda(\cdot\mid s),\pi(\cdot\mid s))\le\lambda .
$$

其中，$\pi_{\mathrm{cand}}$ 是希望采用的候选策略，$\lambda\in[0,1]$ 为混合比例。这一构造把替代收益缩放为原来的 $\lambda$ 倍。

TRPO 中则是直接度量两策略的距离。〔[4](#ref-4)〕
$$
D_{\mathrm{TV}}(p,q)=\tfrac12\sum_x|p(x)-q(x)|,\qquad
\alpha=\max_s D_{\mathrm{TV}}(\pi(\cdot\mid s),\pi'(\cdot\mid s)),\qquad
\epsilon_A=\max_{s,a}|A^\pi(s,a)|.
$$

可以推出：

$$
\begin{aligned}
J(\pi')-J(\pi)
&\ge\mathcal L_\pi(\pi')
 -\frac{4\gamma\epsilon_A}{(1-\gamma)^2}\alpha^2 .
\end{aligned}
$$

右端第一项是可用旧策略估计的收益，第二项为最坏情况下的误差惩罚。两策略越接近，惩罚按 $\alpha^2$ 缩小。

#### 从最大 KL 到单调性

取自然对数，应用 Pinsker 不等式。〔[4](#ref-4)〕

$$
\begin{aligned}
D_{\mathrm{KL}}(p\|q)&=\sum_xp(x)\log\frac{p(x)}{q(x)},\qquad
 D_{\mathrm{TV}}(p,q)^2\le\tfrac12 D_{\mathrm{KL}}(p\|q),\\
D_{\mathrm{KL}}^{\max}(\pi\|\pi')&=\max_s
 D_{\mathrm{KL}}(\pi(\cdot\mid s)\|\pi'(\cdot\mid s)),\\
J(\pi')-J(\pi)&\ge\mathcal L_\pi(\pi')-C_\pi D_{\mathrm{KL}}^{\max}(\pi\|\pi'),
\qquad C_\pi=\frac{2\gamma\epsilon_A}{(1-\gamma)^2}.
\end{aligned}
$$

其中，$D_{\mathrm{KL}}^{\max}$ 取遍所有状态。

$$
\begin{aligned}
M_\pi(\pi')&=J(\pi)+\mathcal L_\pi(\pi')-C_\pi D_{\mathrm{KL}}^{\max}(\pi\|\pi'),\\
\pi_{k+1}&\in\arg\max_{\pi'}M_{\pi_k}(\pi'),\\
J(\pi_{k+1})&\ge M_{\pi_k}(\pi_{k+1})
             \ge M_{\pi_k}(\pi_k)=J(\pi_k).
\end{aligned}
$$

因此，通过在每次迭代中最大化$M_i$，可以保证目标$J$是非递减的。

### 共轭梯度

#### 从最大 KL 到样本平均 KL

理论惩罚系数可能令步长过小，且大状态空间中难以枚举使 KL 最大的状态。实际 TRPO 固定一个平均 KL 预算。〔[4](#ref-4)〕

$$
\begin{aligned}
\ell_k(\theta)&=(1-\gamma)\mathcal L_{\pi_k}(\pi_\theta)
=\mathbb E_k\!\left[\frac{\pi_\theta(a\mid s)}{\pi_k(a\mid s)}A^{\pi_k}(s,a)\right],\\
\bar D_k(\theta)&=\mathbb E_{s\sim d_{\pi_k}^\gamma}
 [D_{\mathrm{KL}}(\pi_k(\cdot\mid s)\|\pi_\theta(\cdot\mid s))],\\
&\boxed{\max_\theta\ \ell_k(\theta)\quad\text{s.t.}\quad\bar D_k(\theta)\le\delta .}
\end{aligned}
$$

其中，$\mathbb E_k$ 对 $s\sim d_{\pi_k}^\gamma,\ a\sim\pi_k$ 取期望。不过，平均 KL 合格时，少数状态的 KL 仍可能超过 $\delta$。

#### 局部子问题

在 $\theta_k$ 处，$\ell_k(\theta_k)=0$，且 KL 的值和一阶导数都为零。〔[4](#ref-4)〕

$$
\begin{aligned}
\ell_k(\theta_k+\Delta)-\ell_k(\theta_k)&\approx g_k^\top\Delta,
&g_k&=\nabla\ell_k(\theta_k),\\
\bar D_k(\theta_k+\Delta)&\approx\tfrac12\Delta^\top H_k\Delta,
&H_k&=\left.\nabla_\theta^2\bar D_k(\theta)\right|_{\theta_k}.
\end{aligned}
$$

其中，$H_k$ 为旧状态分布加权的策略 Fisher 矩阵。

$$
\begin{aligned}
\max_{\frac12\Delta^\top H_k\Delta\le\delta}g_k^\top\Delta
&\Longrightarrow
\Delta_k=\sqrt{\frac{2\delta}{g_k^\top H_k^{-1}g_k}}\,H_k^{-1}g_k,\\
H_kx_k=g_k
&\Longrightarrow
\Delta_k=\sqrt{\frac{2\delta}{g_k^\top x_k}}\,x_k .
\end{aligned}
$$

其中，$x_k$ 是未缩放的自然梯度方向，且精确解满足 $g_k^\top x_k=x_k^\top H_kx_k$。大网络中用共轭梯度（CG）近似解线性方程，每轮只计算一个矩阵向量积：

$$
H_kv=\left.\nabla_\theta\big[(\nabla_\theta\bar D_k(\theta))^\top v\big]\right|_{\theta_k},
\qquad
\widehat\Delta_k=
\sqrt{\frac{2\delta}{\widehat x_k^\top\widehat H_k\widehat x_k}}\;\widehat x_k.
$$

其中，$v$ 是求导时固定的向量，$\widehat H_k$ 是样本平均 KL 的 Hessian，$\widehat x_k$ 是 CG 的近似解。用实际二次型 $\widehat x_k^\top\widehat H_k\widehat x_k$ 缩放，得到预测 KL 等于 $\delta$ 的初始试探步。

### 回溯线搜索与改进检查

初始试探步只满足二次近似约束。将候选参数代回未经泰勒展开的经验目标与经验 KL，逐步缩小步长。〔[4](#ref-4)〕

$$
\theta^{(j)}=\theta_k+\beta^j\widehat\Delta_k,\qquad
j=0,1,\ldots,B,\qquad 0<\beta<1.
$$

其中，$\beta$ 为回溯缩放系数，$B$ 为最多缩步次数。

$$
\begin{aligned}
\widehat\ell_k(\theta)
 &=\widehat{\mathbb E}_k
 \!\left[\frac{\pi_\theta(a_t\mid s_t)}{\pi_k(a_t\mid s_t)}\,\widehat A_t\right],\\
\widehat D_k(\theta)
 &=\widehat{\mathbb E}_k
 [D_{\mathrm{KL}}(\pi_k(\cdot\mid s_t)\|\pi_\theta(\cdot\mid s_t))],\\
\text{接受 }\theta^{(j)}
&\iff\widehat\ell_k(\theta^{(j)})>\widehat\ell_k(\theta_k)
\quad\text{且}\quad\widehat D_k(\theta^{(j)})\le\delta .
\end{aligned}
$$

其中，$\widehat{\mathbb E}_k$ 是同一批旧轨迹上的经验平均，$\widehat A_t$ 在整轮回溯中固定。经验基准 $\widehat\ell_k(\theta_k)=\widehat{\mathbb E}_k[\widehat A_t]$ 可偏离零，故改进量应与旧参数处的实际数值比较。接受第一个同时通过两项检查的候选；若全部失败，取 $\theta_{k+1}=\theta_k$。

### TRPO 的一轮更新

**输入。** 初始策略参数 $\theta_0$、价值参数 $\phi_0$、折扣因子 $\gamma$、KL 预算 $\delta$、回溯系数 $\beta$ 和最多缩步次数 $B$。对 $k=0,1,\ldots$ 重复以下步骤。

**1. 用当前策略采样。**

$$
\pi_k=\pi_{\theta_k},\qquad
\mathcal D_k=\{\tau_i\}_{i=1}^N,\qquad
\tau_i=(s_{i,0},a_{i,0},r_{i,0},\ldots,r_{i,T_i-1},s_{i,T_i}).
$$

其中，$N$ 是回合数，$T_i$ 是第 $i$ 条完整轨迹的动作数。保存旧策略的动作概率及计算 KL 所需的旧分布参数。

**2. 反向累计回报。**

$$
\widehat R_{i,T_i}=0,\qquad
\widehat R_{i,t}=r_{i,t}+\gamma\widehat R_{i,t+1}
=\sum_{l=t}^{T_i-1}\gamma^{l-t}r_{i,l}.
$$

其中，$\widehat R_{i,t}$ 是从第 $t$ 步开始的观测回报，零边界用于真正终止的回合。

**3. 计算优势并拟合价值函数。**

$$
\widehat A_{i,t}=\widehat R_{i,t}-V_{\phi_k}(s_{i,t}),\qquad
\phi_{k+1}\approx\arg\min_\phi\sum_{i,t}
 [V_\phi(s_{i,t})-\widehat R_{i,t}]^2.
$$

其中，$V_{\phi_k}$ 是本轮的状态值基线。先固定 $\widehat A_{i,t}$，再拟合用于下一轮的价值参数，使线搜索期间的目标可比较。

**4. 估计策略梯度。**

$$
\widehat g_k=\left.\nabla_\theta\widehat\ell_k(\theta)\right|_{\theta_k}
=\widehat{\mathbb E}_k\!\left[
 \left.\nabla_\theta\log\pi_\theta(a_{i,t}\mid s_{i,t})\right|_{\theta_k}
 \widehat A_{i,t}\right].
$$

其中，若按批内时间步等权，$\widehat{\mathbb E}_k[h]=\sum_{i,t}h_{i,t}/\sum_iT_i$。

**5. 用 CG 求试探步。**

$$
\widehat H_k=\left.\nabla_\theta^2\widehat D_k(\theta)\right|_{\theta_k},
\qquad
\widehat H_k\widehat x_k\approx\widehat g_k,\qquad
\widehat\Delta_k=\sqrt{\frac{2\delta}{\widehat x_k^\top\widehat H_k\widehat x_k}}\,\widehat x_k .
$$

其中，$\widehat x_k$ 由 Fisher 向量积求出。梯度为零时保留旧策略。

**6. 回溯并提交更新。**

$$
\begin{aligned}
\mathcal I_k
&=\{j\in\{0,\ldots,B\}:
\widehat D_k(\theta^{(j)})\le\delta,\
\widehat\ell_k(\theta^{(j)})>\widehat\ell_k(\theta_k)\},\\
\theta_{k+1}
&=\begin{cases}
\theta_k+\beta^{\min\mathcal I_k}\widehat\Delta_k,&\mathcal I_k\ne\varnothing,\\
\theta_k,&\mathcal I_k=\varnothing .
\end{cases}
\end{aligned}
$$

其中，$\min\mathcal I_k$ 对应第一个通过检查的候选。从 $\theta_{k+1}$ 开始下一轮，再与环境交互采集新轨迹。

## 近端策略优化（PPO）

### 回顾 PG 与 TRPO

#### PG 的局限性

先用旧策略与环境交互，再用优势估计给对数概率梯度加权。

$$
\begin{aligned}
L^{\mathrm{PG}}_{\mathcal D}(\theta)
&=\widehat{\mathbb E}_t[\log\pi_\theta(a_t\mid s_t)\widehat A_t],\\
\widehat g_0
&=\left.\nabla_\theta L^{\mathrm{PG}}_{\mathcal D}(\theta)\right|_{\theta_0}
=\frac1B\sum_{t=1}^B
 \left.\nabla_\theta\log\pi_\theta(a_t\mid s_t)\right|_{\theta_0}\widehat A_t,\\
\theta_1&=\theta_0+\alpha\widehat g_0 .
\end{aligned}
$$

其中，$\theta_0=\theta_{\mathrm{old}}$ 为采样参数，$\mathcal D$ 是含 $B$ 个时间步的样本集，$\widehat{\mathbb E}_t$ 表示样本平均。$\widehat A_t$ 估计旧策略的优势 $Q^{\pi_{\mathrm{old}}}(s_t,a_t)-V^{\pi_{\mathrm{old}}}(s_t)$。求导时固定 $\widehat A_t$，自动微分即可得到 $\widehat g_0$。

$$
\theta_2=\theta_1+\alpha
\underbrace{\frac1B\sum_{t=1}^B
  \left.\nabla_\theta\log\pi_\theta(a_t\mid s_t)\right|_{\theta_1}\widehat A_t}
 _{\nabla L^{\mathrm{PG}}_{\mathcal D}(\theta_1)} .
$$

第二步里，网络参数已是 $\theta_1$，但状态、动作和优势均来自 $\pi_{\theta_0}$。这与按 $\pi_{\theta_1}$ 重新采样、重新估计优势得到的在策略梯度一般有差异。

#### TRPO 的局限性

TRPO 在固定旧状态与旧优势的前提下，用概率比重新加权采样动作。

$$
r_t(\theta)=\frac{\pi_\theta(a_t\mid s_t)}
                  {\pi_{\mathrm{old}}(a_t\mid s_t)},\qquad
L^{\mathrm{CPI}}(\theta)=\widehat{\mathbb E}_t[r_t(\theta)\widehat A_t],
\qquad r_t(\theta_{\mathrm{old}})=1.
$$

其中，$r_t$ 是同一状态下同一动作的新旧概率比；CPI 指的是保守策略迭代。比率修正给定状态时的动作分布，而状态仍取自旧轨迹。TRPO 的优化问题就是：

$$
\max_\theta L^{\mathrm{CPI}}(\theta)
\quad\text{s.t.}\quad
\bar D(\theta)=\widehat{\mathbb E}_t\!
 \left[D_{\mathrm{KL}}\!\left(\pi_{\mathrm{old}}(\cdot\mid s_t)
 \,\|\,\pi_\theta(\cdot\mid s_t)\right)\right]\le\delta .
$$

其中，$\bar D$ 是在旧样本状态上计算的平均 KL 散度，$\delta>0$ 为信赖域预算。离散动作下，单个状态的 KL 对该状态的整个动作分布求和，而 $r_t$ 只用被采动作的概率。

将上述 KL 约束写成惩罚项，对应的目标为 $L^{\mathrm{CPI}}-\beta\bar D$。在旧参数附近，分别对收益作一阶展开、对 KL 作二阶展开。

$$
\begin{aligned}
g&=\nabla L^{\mathrm{CPI}}(\theta_{\mathrm{old}}),\qquad
H=\nabla^2\bar D(\theta_{\mathrm{old}}),\\
L^{\mathrm{CPI}}(\theta_{\mathrm{old}}+\Delta)-L^{\mathrm{CPI}}(\theta_{\mathrm{old}})
&\approx g^\top\Delta,\qquad
\bar D(\theta_{\mathrm{old}}+\Delta)\approx\tfrac12\Delta^\top H\Delta .
\end{aligned}
$$

其中，$\Delta=\theta-\theta_{\mathrm{old}}$，$H$ 是 KL 的 Hessian。

$$
\begin{aligned}
\max_\Delta\ \left(g^\top\Delta-\tfrac{\beta}{2}\Delta^\top H\Delta\right)
&\Longrightarrow g-\beta H\Delta=0
\Longrightarrow \Delta^*=\tfrac1\beta H^{-1}g,\\
\bar D(\theta_{\mathrm{old}}+\Delta^*)
&\approx \frac{g^\top H^{-1}g}{2\beta^2}.
\end{aligned}
$$

实际训练中 $g,H$ 都会变，同一个 $\beta$ 对应的实际 KL 也会变，所以固定$\beta$不可取。故TRPO 直接给定 $\delta$，用共轭梯度求方向，再回溯检查候选步，过于复杂。

### PPO-Clip：截断替代目标

对每个时间步，取原始收益与裁剪收益中较小的一项，再对样本求平均。〔[5](#ref-5)〕

$$
\begin{aligned}
c_\epsilon(r)&=\operatorname{clip}(r,1-\epsilon,1+\epsilon)
=\begin{cases}
1-\epsilon,&r<1-\epsilon,\\
r,&1-\epsilon\le r\le1+\epsilon,\\
1+\epsilon,&r>1+\epsilon,
\end{cases}\\
\ell_t^{\mathrm{CLIP}}(\theta)
&=\min\!\left(r_t(\theta)\widehat A_t,\ c_\epsilon(r_t(\theta))\widehat A_t\right),\\
L^{\mathrm{CLIP}}(\theta)&=\widehat{\mathbb E}_t[\ell_t^{\mathrm{CLIP}}(\theta)] .
\end{aligned}
$$

其中，$0<\epsilon<1$ 是裁剪宽度。令 $r=r_t(\theta)$，按 $\widehat A_t$ 的符号拆开，便能看清外层 $\min$ 的作用。

$$
\widehat A_t>0:\qquad
\ell_t^{\mathrm{CLIP}}=\widehat A_t\min(r,1+\epsilon)
=\begin{cases}
r\widehat A_t,&r\le1+\epsilon,\\
(1+\epsilon)\widehat A_t,&r>1+\epsilon .
\end{cases}
$$

正优势表示该动作优于旧策略在该状态的平均表现。提高 $r$ 能提高目标，直到上界 $1+\epsilon$；若动作概率反而下降到下界以下，目标仍随 $r$ 下降，保留纠正方向的梯度。

$$
\widehat A_t<0:\qquad
\ell_t^{\mathrm{CLIP}}=\widehat A_t\max(r,1-\epsilon)
=\begin{cases}
(1-\epsilon)\widehat A_t,&r<1-\epsilon,\\
r\widehat A_t,&r\ge1-\epsilon .
\end{cases}
$$

负优势时，降低 $r$ 能提高目标，直到下界 $1-\epsilon$。若 $\widehat A_t=0$，该样本的策略项恒为零。

在采样点 $r_t=1$处，原始项和裁剪项在一个邻域内重合。

$$
\begin{aligned}
L^{\mathrm{CLIP}}(\theta_{\mathrm{old}})
 &=L^{\mathrm{CPI}}(\theta_{\mathrm{old}})=\widehat{\mathbb E}_t[\widehat A_t],\\
\nabla_\theta r_t(\theta)&=r_t(\theta)\nabla_\theta\log\pi_\theta(a_t\mid s_t),\\
\left.\nabla L^{\mathrm{CLIP}}\right|_{\theta_{\mathrm{old}}}
 &=\left.\nabla L^{\mathrm{CPI}}\right|_{\theta_{\mathrm{old}}}
 =\left.\nabla L^{\mathrm{PG}}_{\mathcal D}\right|_{\theta_{\mathrm{old}}}
 =\widehat g_0 .
\end{aligned}
$$

三个目标从同一个策略梯度出发。离开旧参数后，每个样本都有 $\ell_t^{\mathrm{CLIP}}\le r_t\widehat A_t$，故 $L^{\mathrm{CLIP}}\le L^{\mathrm{CPI}}$。

![论文图 2：沿策略更新方向，未裁剪目标继续上升，裁剪目标在更新点附近达到峰值，随后下降。](./images/policy-gradient-ppo/hopper-update.png)

**图 1　Hopper-v1 第一次策略更新。** 图取自 PPO 论文图 2。〔[5](#ref-5)〕横轴在参数空间中取点，再在同一批旧样本上计算各条曲线。
$$
\theta(u)=\theta_{\mathrm{old}}+u(\theta_{\mathrm{new}}-\theta_{\mathrm{old}}),
\qquad u=0\ \text{为采样点},\qquad u=1\ \text{为本轮更新点}.
$$

其中，$u$ 是参数插值系数。橙线为 $L^{\mathrm{CPI}}$，绿线只对概率比裁剪，红线为逐样本取 $\min$ 后的 $L^{\mathrm{CLIP}}$，蓝线为平均 KL。红线在 $u=1$ 附近达到峰值，此时平均 KL 约为 $0.02$。继续走时，有利变化的收益可被截平，不利变化的损失仍然计入，整批目标因而可能下降。

### PPO-Penalty：自适应 KL 惩罚

另一种做法是在收益中扣除平均 KL。本轮优化期间固定惩罚系数，直接对目标求一阶导数。

$$
\begin{aligned}
L^{\mathrm{KLPEN}}(\theta)
 &=\widehat{\mathbb E}_t[r_t(\theta)\widehat A_t]-\beta_k\bar D(\theta),\\
\nabla_\theta L^{\mathrm{KLPEN}}(\theta)
 &=\widehat{\mathbb E}_t[r_t(\theta)\widehat A_t
      \nabla_\theta\log\pi_\theta(a_t\mid s_t)]
      -\beta_k\nabla_\theta\bar D(\theta),\\
\theta&\leftarrow\theta+\alpha\,\nabla_\theta L^{\mathrm{KLPEN}}_{\mathcal B}(\theta).
\end{aligned}
$$

其中，$k$ 为采样轮次，$\mathcal B$ 为当前小批量。每个小批量的更新都包含其 KL 惩罚梯度。相比 TRPO，这里省去了求解二阶方向与回溯线搜索。

$$
d_k=\bar D(\theta_{\mathrm{new}}),\qquad
\beta_{k+1}=
\begin{cases}
\beta_k/2,&d_k<d_{\mathrm{targ}}/1.5,\\
2\beta_k,&d_k>1.5\,d_{\mathrm{targ}},\\
\beta_k,&\text{其余情况}.
\end{cases}
$$

其中，$d_k$ 是本轮多次梯度更新结束后，在本轮整批状态上测得的新旧策略平均 KL，$d_{\mathrm{targ}}>0$ 为目标值。偏小则下一轮放松惩罚，偏大则收紧。

### 完整的 PPO 更新

#### 采样与优势估计

采用 Actor–Critic 形式。策略 $\pi_\theta$ 选择动作，价值函数 $V_\phi$ 为估计优势提供基线。下文用广义优势估计（GAE）将多个时间步的时序差分残差加权求和。〔[6](#ref-6)〕

**1. 固定旧策略并采样。**

$$
\theta_{\mathrm{old}}\leftarrow\theta,\qquad
\mathcal D=\{(s_{i,t},a_{i,t},R_{i,t},s_{i,t+1},
           \log\pi_{\mathrm{old}}(a_{i,t}\mid s_{i,t}))\}_{i=1,\ldots,N;\ t=0,\ldots,T-1},
\qquad B=NT .
$$

其中，$N$ 为并行采样者数，$T$ 为每个采样者与环境交互的步数，$R_{i,t}$ 为执行动作后收到的奖励。

**2. 反向递推 GAE。**
$$
\begin{aligned}
\delta_t &=R_t+\gamma V_{\mathrm{old}}(s_{t+1})-V_{\mathrm{old}}(s_t),\\
\widehat A_t
 &=\sum_{l=0}^{h-t-1}(\gamma\lambda)^l\delta_{t+l}
 =\delta_t+\gamma\lambda\widehat A_{t+1},
 \qquad \widehat A_h=0,\\
V_t^{\mathrm{targ}}&=V_{\mathrm{old}}(s_t)+\widehat A_t .
\end{aligned}
$$

其中，$V_{\mathrm{old}}$ 为采样时的价值估计，$\gamma$ 为奖励折扣，$\lambda\in[0,1]$ 为 GAE 衰减参数，$h$ 是当前连续轨迹段的结束位置。

#### 联合目标与多轮小批量优化

**3. 构造策略、价值和熵的联合目标。**
$$
\begin{aligned}
L_t^{\mathrm{VF}}(\phi)&=(V_\phi(s_t)-V_t^{\mathrm{targ}})^2,\\
S[\pi_\theta](s_t)&=-\sum_a\pi_\theta(a\mid s_t)\log\pi_\theta(a\mid s_t),\\
L^{\mathrm{CLIP+VF+S}}(\theta,\phi)
 &=\widehat{\mathbb E}_t[
 \ell_t^{\mathrm{CLIP}}(\theta)-c_1 L_t^{\mathrm{VF}}(\phi)+c_2 S[\pi_\theta](s_t)] .
\end{aligned}
$$

其中，$\phi$ 为价值参数，可与策略共享部分网络；$S$ 是离散动作分布的熵。最大化联合目标时，$c_1>0$ 使价值预测靠近目标，$c_2\ge0$ 奖励较高的策略熵以鼓励探索。

**4. 打乱 $NT$ 个样本，按大小 $M$ 分批，遍历 $K$ 个 epoch。**

$$
\begin{aligned}
r_t(\theta)
 &=\exp\!\left(\log\pi_\theta(a_t\mid s_t)
               -\log\pi_{\mathrm{old}}(a_t\mid s_t)\right),\\
(\theta,\phi)&\leftarrow(\theta,\phi)+\alpha\,\nabla_{(\theta,\phi)}L_{\mathcal B},\\
\text{每轮梯度更新次数}&=K\left\lceil\frac{NT}{M}\right\rceil .
\end{aligned}
$$

其中，$L_{\mathcal B}$ 是当前小批量上的联合目标，$M\le NT$。

**5. 同步策略，开始下一轮。**
$$
\theta_{\mathrm{old}}\leftarrow\theta
\qquad\Longrightarrow\qquad
\mathcal D_{\mathrm{next}}\sim\pi_{\theta_{\mathrm{old}}}.
$$

## 参考文献

1. <a id="ref-1" name="ref-1"></a>赵世钰．《强化学习的数学原理》．清华大学出版社，2025．第 9 章 [策略梯度方法](https://github.com/MathFoundationRL/Book-Mathematical-Foundation-of-Reinforcement-Learning/blob/main/3%20-%20Chapter%209%20Policy%20Gradient%20Methods.pdf)
2. <a id="ref-2" name="ref-2"></a>Williams, R. J. (1992). Simple statistical gradient-following algorithms for connectionist reinforcement learning. *Machine Learning*, 8, 229–256. [原文 DOI](https://doi.org/10.1007/BF00992696)
3. <a id="ref-3" name="ref-3"></a>Kakade, S. (2001). A Natural Policy Gradient. *Advances in Neural Information Processing Systems*, 14. [会议论文 PDF](https://proceedings.neurips.cc/paper/2001/file/4b86abe48d358ecf194c56c69108433e-Paper.pdf)
4. <a id="ref-4" name="ref-4"></a>Schulman, J. 等（2015）．[Trust Region Policy Optimization](https://proceedings.mlr.press/v37/schulman15.html)．ICML，1889–1897。
5. <a id="ref-5" name="ref-5"></a>Schulman, J. 等（2017）．[Proximal Policy Optimization Algorithms](https://arxiv.org/abs/1707.06347)．arXiv:1707.06347。
6. <a id="ref-6" name="ref-6"></a>Schulman, J. 等（2015）．[High-Dimensional Continuous Control Using Generalized Advantage Estimation](https://arxiv.org/abs/1506.02438)．arXiv:1506.02438。
