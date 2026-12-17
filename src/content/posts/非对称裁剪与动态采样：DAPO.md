---
title: 非对称裁剪与动态采样：DAPO
image: /assets/post-card/post-card-20-v20260818.jpg
cardImagePosition: center 40%
published: 2026-12-17
description: 从 GRPO 的探索与优化局限出发，解析 DAPO 的非对称裁剪、动态采样、Token-level 策略梯度损失及超长奖励塑形机制。
tags:
  - DAPO
  - Post-training
category: LLM
section: notes
author: nikonikoni
draft: false
---

# 非对称裁剪与动态采样：DAPO


## 一、DAPO 的目标函数

DAPO在 GRPO 的基础上，引入非对称裁剪、动态采样、Token-level PG Loss 和 Overlong Reward Shaping，以改善长思维链 RL 训练中的探索能力、采样效率与训练稳定性。

考虑到长推理时，模型分布可能与初始模型显著偏离，DAPO 移除了 Reference Model 的 KL 惩罚，其目标函数为：

$$
\boxed{
\begin{aligned}
\mathcal J_{\mathrm{DAPO}}(\theta)
=&\ \mathbb E_{(q,a)\sim\mathcal D,\ \{o_i\}_{i=1}^G\sim\pi_{\theta_{\mathrm{old}}}(\cdot\mid q)}
\left[
\frac{1}{\sum_{i=1}^{G}|o_i|}
\sum_{i=1}^{G}\sum_{t=1}^{|o_i|}
\min\left(r_{i,t}(\theta)\hat A_{i,t},\right.\right.\\
&\left.\left.\qquad
\operatorname{clip}(r_{i,t}(\theta),1-\varepsilon_{\mathrm{low}},1+\varepsilon_{\mathrm{high}})\hat A_{i,t}
\right)
\right].
\end{aligned}
}
$$

满足采样约束：

$$
0<\left|\left\{o_i\mid\operatorname{is\_equivalent}(a,o_i)\right\}\right|<G.
$$

其中，$q$ 为问题，$a$ 为标准答案，$\mathcal D$ 为训练数据集，$G$ 为 Group Size，$o_i$ 为第 $i$ 个回答，$|o_i|$ 为其 Token 数量。

重要性比率与组相对优势仍沿用 GRPO 的定义：

$$
r_{i,t}(\theta)=\frac{\pi_\theta(o_{i,t}\mid q,o_{i,<t})}{\pi_{\theta_{\mathrm{old}}}(o_{i,t}\mid q,o_{i,<t})},
\qquad
\hat A_{i,t}=\frac{R_i-\bar R}{\operatorname{std}(R_1,\ldots,R_G)},
\qquad
\bar R=\frac{1}{G}\sum_{j=1}^{G}R_j.
$$

其中 $R_i$ 为第 $i$ 个完整回答的奖励。重要性比率为 **Token-level**，优势估计为 **Response-level**，即同一回答中的所有 Token 共享同一个优势估计。

## 二、Clip-Higher

### 2.1 熵坍缩

在原始 GRPO 的训练过程中，策略熵可能迅速下降，使同一问题采样得到的多个回答趋于一致。

对于状态 $s_t=(q,o_{<t})$，策略熵为：

$$
\mathcal H\big(\pi_\theta(\cdot\mid s_t)\big)
=-\sum_{v\in\mathcal V}\pi_\theta(v\mid s_t)\log\pi_\theta(v\mid s_t).
$$

其中 $\mathcal V$ 为词表，$v$ 为候选 Token。熵下降意味着概率分布趋于集中，策略过早趋于确定性可能限制新的推理路径的探索。

### 2.2 GRPO 中 Clipping 的局限性

记单个 Token 的代理目标为：

$$
\ell(r,\hat A)=\min\big(r\hat A,\operatorname{clip}(r,1-\varepsilon,1+\varepsilon)\hat A\big),
\qquad
r=\frac{p_\theta}{p_{\mathrm{old}}}=\frac{\pi_\theta(o_t\mid s_t)}{\pi_{\theta_{\mathrm{old}}}(o_t\mid s_t)}.
$$

考虑 $\hat A>0$ 的情况：

$$
\ell(r,\hat A)=
\begin{cases}
r\hat A,&r\leq 1+\varepsilon,\\
(1+\varepsilon)\hat A,&r>1+\varepsilon.
\end{cases}
$$

当 $r>1+\varepsilon$ 时，代理目标不再随 $r$ 增大而增大，对该比率的直接梯度为零。上裁剪临界点为：

$$
r=1+\varepsilon
\quad\Longrightarrow\quad
p_\theta=(1+\varepsilon)p_{\mathrm{old}}.
$$

因此，从旧策略概率到上裁剪临界点的绝对变化量为：

$$
\boxed{\Delta p=\varepsilon p_{\mathrm{old}}.}
$$

Clipping 约束的是概率的相对变化。对于不同的 Token，即使采用相同的 $\varepsilon$，其绝对概率增长空间也不同。

这使得低概率 Token 的绝对概率增长空间较小，难以得到充分强化；而高概率 Token 更容易进一步占据概率分布，从而限制探索。

### 2.3 非对称裁剪

DAPO 将原有的裁剪系数 $\varepsilon$ 替换为为 $\varepsilon_{\mathrm{low}}$ 和 $\varepsilon_{\mathrm{high}}$。单个 Token 的代理目标可写为：

$$
\boxed{
\ell(r,\hat A)=
\begin{cases}
\hat A\min(r,1+\varepsilon_{\mathrm{high}}),&\hat A>0,\\
\hat A\max(r,1-\varepsilon_{\mathrm{low}}),&\hat A<0,\\
0,&\hat A=0.
\end{cases}
}
$$

DAPO 提高上裁剪系数，同时保持较小的下裁剪系数。

一方面，放宽正优势行为被强化时的限制，为低概率 Token 的增长提供更多空间；另一方面，避免过度降低其他行为的概率，防止采样空间进一步坍缩。

## 三、动态采样

回顾目标函数中的采样约束：

$$
0<\left|\left\{o_i\mid\operatorname{is\_equivalent}(a,o_i)\right\}\right|<G.
$$

记组内准确率为：

$$
\operatorname{Acc}(q)=\frac{1}{G}\sum_{i=1}^{G}\mathbb I[\operatorname{is\_equivalent}(a,o_i)].
$$

则约束等价于：

$$
\boxed{0<\operatorname{Acc}(q)<1.}
$$

考虑基于正确性的二值奖励：

- 若 $\operatorname{Acc}(q)=1$，则 $R_i=1$，$R_i-\bar R=0$；
- 若 $\operatorname{Acc}(q)=0$，则 $R_i=-1$，$R_i-\bar R=0$。

两种情况下组内奖励标准差均为零，则：

$$
\hat A_{i,t}=\frac{R_i-\bar R}{\operatorname{std}(R_1,\ldots,R_G)+\delta}=0.
$$

因此，这些回答组无法提供有效的策略梯度信号。随着训练进行，完全正确的回答组可能不断增多，使每个 Batch 中有效样本组的数量减少。

DAPO 过滤组内准确率为 $0$ 或 $1$ 的回答组，并继续进行 Rollout，直到有效样本组的数量达到预期 Batch Size，从而提高了训练样本的利用效率。

## 四、Token-level 策略梯度损失

### 4.1 GRPO 的 Response-level Loss

我们暂时忽略 KL 惩罚，记单个 Token 的代理目标为 $\ell_{i,t}(\theta)$。对于某个问题的一组回答，GRPO 的组内目标为：

$$
\mathcal J_{\mathrm{GRPO}}^{(q)}(\theta)=\frac{1}{G}\sum_{i=1}^{G}\frac{1}{|o_i|}\sum_{t=1}^{|o_i|}\ell_{i,t}(\theta).
$$

则每个 Token 的聚合权重与整个回答的总权重分别为：

$$
\boxed{
w_{i,t}^{\mathrm{GRPO}}=\frac{1}{G|o_i|},
\qquad
w_i^{\mathrm{GRPO}}=\sum_{t=1}^{|o_i|}w_{i,t}^{\mathrm{GRPO}}=\frac{1}{G}.
}
$$

其中，每个回答的总权重相同；而当 $|o_i|$ 增大时，单个 Token 的权重减小。

这在 Long-CoT RL 中会带来两个问题：

- 对高质量长回答，对其内部有价值的推理行为强化不足，削弱模型学习长思维链的能力；
- 对低质量长回答，对其内部无意义的重复行为惩罚不足，可能导致策略熵与回答长度出现异常增长。

### 4.2 DAPO 的 Token-level Loss

DAPO 不再逐回答进行长度归一化，而是对组内所有回答的 Token 统一求平均：

$$
\mathcal J_{\mathrm{DAPO}}^{(q)}(\theta)=\frac{1}{\sum_{i=1}^{G}|o_i|}\sum_{i=1}^{G}\sum_{t=1}^{|o_i|}\ell_{i,t}(\theta).
$$

则：

$$
\boxed{
w_{i,t}^{\mathrm{DAPO}}=\frac{1}{\sum_{j=1}^{G}|o_j|},
\qquad
w_i^{\mathrm{DAPO}}=\frac{|o_i|}{\sum_{j=1}^{G}|o_j|}.
}
$$

这样就避免了长回答中的正向或负向学习信号被稀释的问题。

## 五、超长奖励塑形

### 5.1 动机

LLM 强化学习中通常设置最大生成长度，达到该长度仍未结束的回答将被截断。

基于规则的正确性奖励为：

$$
R_{\mathrm{acc}}(o,a)=
\begin{cases}
+1,&\operatorname{is\_equivalent}(a,o),\\
-1,&\text{otherwise}.
\end{cases}
$$

但回答被截断并不意味着其推理过程错误。若仅因未能在长度限制内给出正确答案而受到惩罚，合理的推理行为也可能获得负向学习信号，从而引入 Reward Noise。

### 5.2 Overlong Filtering

对于被截断的回答，屏蔽其策略损失，使其不直接参与策略更新。

定义回答级掩码：

$$
m_i=\begin{cases}
1,&o_i\text{ 未被截断},\\
0,&o_i\text{ 被截断}.
\end{cases}
$$

则：

$$
\tilde\ell_{i,t}(\theta)=m_i\ell_{i,t}(\theta),
\qquad
\nabla_\theta\tilde\ell_{i,t}(\theta)=0\quad\text{when }m_i=0.
$$

Overlong Filtering 能够减少截断样本带来的奖励噪声，但其局限在于没有显式引导模型避免不必要的超长回答。

### 5.3 Soft Overlong Punishment

DAPO 在正确性奖励的基础上引入长度惩罚：

$$
\boxed{R_i=R_{\mathrm{acc}}(o_i,a)+R_{\mathrm{len}}(o_i).}
$$

设 $L_{\max}$ 为最大生成长度，$L_{\mathrm{cache}}$ 为软惩罚缓冲区长度。长度惩罚函数为：

$$
\boxed{
R_{\mathrm{len}}(o_i)=
\begin{cases}
0,&|o_i|\leq L_{\max}-L_{\mathrm{cache}},\\[4pt]
\dfrac{L_{\max}-L_{\mathrm{cache}}-|o_i|}{L_{\mathrm{cache}}},
&L_{\max}-L_{\mathrm{cache}}<|o_i|\leq L_{\max},\\[8pt]
-1,&|o_i|>L_{\max}.
\end{cases}
}
$$

读者可能会觉得这与 Token-level Loss 矛盾了，其实不然。Token-level Loss 修改的是 Token 的损失权重；而 Soft Overlong Punishment 修改的是回答的奖励及其组相对优势。

在裁剪未生效的区域，单个 Token 的策略梯度项为：

$$
\frac{1}{\sum_{j=1}^{G}|o_j|}\hat A_i\,r_{i,t}(\theta)\nabla_\theta\log\pi_\theta(o_{i,t}\mid q,o_{i,<t}).
$$

Token-level Loss 避免长回答中的正向、负向学习信号被稀释；长度惩罚则为过长回答提供额外的负奖励。这两者共同引导模型学习高质量且长度合理的推理过程。

## 六、Algorithm

```text
输入：初始策略模型 π_θ；奖励模型 R；任务问题集 D；超参数 ε_low、ε_high

 1: 对于 step = 1, ..., M，执行：
 2:     从 D 中采样一个 Batch D_b
 3:     更新旧策略模型 π_{θ_old} ← π_θ
 4:     对每个问题 q ∈ D_b，从 π_{θ_old}(·|q) 中采样 G 个回答 {o_i}_{i=1}^G
 5:     使用 R 计算每个采样回答 o_i 的奖励 {R_i}_{i=1}^G
 6:     过滤不符合条件的回答，将剩余回答加入动态采样缓冲区
 7:     若缓冲区大小 n_b < N：
 8:         继续下一次外层循环
 9:     对缓冲区中的每个回答 o_i，计算其第 t 个 Token 的优势 Â_{i,t}
10:     对于 iteration = 1, ..., μ，执行：
11:         通过最大化 DAPO 目标函数更新策略模型 π_θ

输出：π_θ
```

## 参考文献

- Yu, Q., et al. (2025). *DAPO: An Open-Source LLM Reinforcement Learning System at Scale*. [arXiv:2503.14476v1](https://arxiv.org/abs/2503.14476v1).
- Shao, Z., et al. (2024). *DeepSeekMath: Pushing the Limits of Mathematical Reasoning in Open Language Models*. [arXiv:2402.03300](https://arxiv.org/abs/2402.03300).
