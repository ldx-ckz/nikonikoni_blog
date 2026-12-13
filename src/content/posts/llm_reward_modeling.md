---
title: LLM 中的奖励模型
image: /assets/post-card/post-card-45-v20261213.jpg
cardImagePosition: center 25%
published: 2026-12-13
description: 从 Bradley-Terry 偏好建模出发，系统梳理 ORM、PRM 的数学原理、训练方式与奖励聚合。
tags:
  - RLHF
  - Post-training
  - LLM
category: LLM
section: notes
author: nikonikoni
---

# LLM 中的奖励模型

## 1. Reward Modeling

在传统强化学习中，智能体通过不断与环境交互获得奖励。假设环境具有确定性的奖励函数：

$$
r_t=R(s_t,a_t),
$$

智能体的目标是最大化期望累积奖励。然而，在 LLM 后训练中，复杂的人类偏好难以用显式的奖励函数描述。因此，我们可以训练一个参数化的奖励模型：

$$
r_\phi(x,y)\in\mathbb R,
$$

其中，$x$ 为 prompt，$y$ 为 completion，$\phi$ 为奖励模型的参数。

若要直接拟合奖励值，我们需要大量带有人类评分的回答样本。但如果人类只能提供两个回答之间的偏好关系，又该如何训练奖励模型呢？

## 2. Bradley-Terry Reward Model

### 2.1 Preference Modeling

Bradley-Terry 模型假设每个对象 $i$ 具有一个潜在强度 $p_i>0$，定义对象 $i$ 优于对象 $j$ 的概率为：

$$
P(i\succ j)=\frac{p_i}{p_i+p_j}.
$$

设模型输出的分数为 $r_i,r_j\in\mathbb R$，令 $p_i=e^{r_i},\ p_j=e^{r_j}$，则：

$$
\begin{aligned}
P(i\succ j)
&=\frac{e^{r_i}}{e^{r_i}+e^{r_j}}\\
&=\frac{1}{1+e^{r_j-r_i}}\\
&=\sigma(r_i-r_j),
\end{aligned}
$$

其中 $\sigma(z)=1/(1+e^{-z})$ 为 Sigmoid 函数。偏好概率随分数差单调增加，当两个分数相等时，偏好概率为 $0.5$。

对于任意常数 $c$，有：

$$
\sigma((r_i+c)-(r_j+c))=\sigma(r_i-r_j).
$$

因此，在 Bradley-Terry 模型中，偏好数据约束的是分数差，而非分数的绝对大小。

### 2.2 Training Objective

给定 prompt $x$，LLM 生成两个回答，奖励模型分别为其评分。记人类偏好的回答为 $y_c$，另一个回答为 $y_r$，则：

$$
P_\phi(y_c\succ y_r\mid x)
=\sigma\big(r_\phi(x,y_c)-r_\phi(x,y_r)\big).
$$

对于偏好数据集：

$$
\mathcal D_{\mathrm{pref}}=
\{(x^{(i)},y_c^{(i)},y_r^{(i)})\}_{i=1}^{N},
$$

假设偏好观测条件独立，其似然函数为：

$$
\mathcal P(\phi;\mathcal D_{\mathrm{pref}})
=\prod_{i=1}^{N}
P_\phi(y_c^{(i)}\succ y_r^{(i)}\mid x^{(i)}).
$$

其损失函数为：

$$
\boxed{
\mathcal L_{\mathrm{BT}}(\phi)
=-\mathbb E_{(x,y_c,y_r)\sim\mathcal D_{\mathrm{pref}}}
\left[\log\sigma\big(r_\phi(x,y_c)-r_\phi(x,y_r)\big)\right]
}
$$

### 2.3 Model Architecture

对于一个普通的 decoder-only Transformer，设分词后的输入为：

$$
(x,y)=(u_1,u_2,\ldots,u_T),
$$

最后一层隐藏状态为：

$$
H=(h_1,h_2,\ldots,h_T)\in\mathbb R^{T\times d},
$$

其中 $T$ 为输入序列长度，$d$ 为隐藏维度。取最后一个有效 token 的隐藏状态 $h_T\in\mathbb R^d$，通过一个线性的 Reward Head 得到：

$$
\boxed{r_\phi(x,y)=w^\top h_T+b,\qquad w\in\mathbb R^d,\ b\in\mathbb R.}
$$

由于 causal attention 的存在，$h_T$ 可以利用此前所有 token 的信息。

## 3. Outcome Reward Model（ORM）

### 3.1 Outcome Supervision

在上述 Bradley-Terry 模型中，人类提供的监督信号为 $y_c\succ y_r$。而对于数学等具有明确正确答案的任务，可以通过验证函数 $g$ 直接令正确答案的标签为 $1$，错误答案的标签为 $0$：

$$
z=g(x,y)\in\{0,1\}.
$$

于是，监督数据变为带有结果标签的单个回答：

$$
\mathcal D_{\mathrm{pref}}=
\{(x^{(i)},y_c^{(i)},y_r^{(i)})\}_{i=1}^{N}
\quad\longrightarrow\quad
\mathcal D_{\mathrm{outcome}}=
\{(x^{(i)},y^{(i)},z^{(i)})\}_{i=1}^{N}.
$$

### 3.2 Training Objective

奖励模型仍然输出 $r_\phi(x,y)\in\mathbb R$，此时直接使用 Sigmoid 函数预测最终答案正确的概率：

$$
p_\phi(x,y)=P_\phi(z=1\mid x,y)=\sigma(r_\phi(x,y)).
$$

由于 $z\in\{0,1\}$，可以用 Bernoulli 分布描述标签的条件概率：

$$
P_\phi(z\mid x,y)
=p_\phi(x,y)^z(1-p_\phi(x,y))^{1-z}.
$$

得到二元交叉熵损失（BCE）：

$$
\boxed{
\mathcal L_{\mathrm{ORM}}(\phi)
=-\mathbb E_{\mathcal D_{\mathrm{outcome}}}
[z\log p+(1-z)\log(1-p)]
}
$$

其中 $p=p_\phi(x,y)$。

### 3.3 Model Architecture

ORM 有两种典型的实现方式。

**(1) Solution-level ORM**

取最后一个有效 token 的最后一层隐藏状态 $h_T$，得到整个回答的奖励分数：

$$
r_\phi(x,y)=w^\top h_T+b.
$$

网络结构与 Bradley-Terry 奖励模型相同。

**(2) Token-level ORM**

设回答由 $M$ 个 token 组成：

$$
y=(y_1,y_2,\ldots,y_M),\qquad y_{\le t}=(y_1,\ldots,y_t).
$$

对每个回答前缀预测最终结果正确的概率：

$$
p_{\phi,t}=\sigma(r_\phi(x,y_{\le t})).
$$

每一个回答 token 共享同一个最终结果标签 $z$，因此，采用逐序列求和的损失为：

$$
\boxed{
\mathcal L_{\mathrm{ORM}}^{\mathrm{token}}(\phi)
=-\mathbb E_{\mathcal D_{\mathrm{outcome}}}
\left[\sum_{t=1}^{M}
\big(z\log p_{\phi,t}+(1-z)\log(1-p_{\phi,t})\big)\right]
}
$$

## 4. Process Reward Model（PRM）

### 4.1 Process Supervision

ORM 的监督信号仅来自最终结果，而对于复杂的推理问题，我们需要考虑一系列相互依赖的推理步骤：

$$
y=(s_1,s_2,\ldots,s_K),
$$

其中 $s_k$ 表示第 $k$ 个推理步骤，可以包含多个 token。最终答案正确并不能保证每个中间步骤都正确，最终答案错误也无法直接指出错误发生在哪一步。

因此，令 $c_k\in\{0,1\}$ 表示第 $k$ 个步骤的正确性，构造过程监督数据集：

$$
\mathcal D_{\mathrm{PRM}}=
\{(x,y,(c_1,c_2,\ldots,c_K))\}.
$$

### 4.2 Training Objective

定义推理前缀：

$$
s_{\le k}=(s_1,\ldots,s_k),
\qquad r_{\phi,k}=r_\phi(x,s_{\le k}).
$$

令 $p_{\phi,k}=\sigma(r_{\phi,k})$ 表示当前步骤正确的预测概率，则：

$$
\begin{aligned}
P_\phi(c_k\mid x,s_{\le k})
&=\sigma(r_{\phi,k})^{c_k}
(1-\sigma(r_{\phi,k}))^{1-c_k}\\
&=p_{\phi,k}^{c_k}(1-p_{\phi,k})^{1-c_k}.
\end{aligned}
$$

其损失函数为：

$$
\boxed{
\mathcal L_{\mathrm{PRM}}(\phi)
=-\mathbb E_{\mathcal D_{\mathrm{PRM}}}
\left[\frac1K\sum_{k=1}^{K}
\big(c_k\log p_{\phi,k}+(1-c_k)\log(1-p_{\phi,k})\big)\right]
}
$$

### 4.3 Model Architecture

对于每一个推理步骤，取其最后一个 token 对应的最后一层隐藏状态。设第 $k$ 步结束的位置为 $t_k\in\{1,\ldots,T\}$，则：

$$
h_{t_k}\in\mathbb R^d,\qquad
r_{\phi,k}=w^\top h_{t_k}+b.
$$

所有步骤共享同一个 Reward Head。由于 causal attention 的存在，模型可以在一次前向传播中对所有步骤进行评分，而每个评分只依赖当前及之前的推理步骤。

### 4.4 Reward Aggregation

训练完成后，对于一个包含 $K$ 个推理步骤的回答，我们可以获得预测分数 $(p_1,p_2,\ldots,p_K)$。若要评价完整回答，常用以下两种方式。

**(1) Product Aggregation**

$$
R_{\mathrm{prod}}(x,y)=\prod_{k=1}^{K}p_k
\quad\Longrightarrow\quad
\log R_{\mathrm{prod}}=\sum_{k=1}^{K}\log p_k.
$$

**(2) Minimum Aggregation**
$$
R_{\min}(x,y)=\min_{1\le k\le K}p_k.
$$

## 5. Automatic Process Supervision

### 5.1 MC Estimation

在 ORM 中，只需要检查最终答案；而在人工监督的 PRM 中，需要逐步判断推理过程，标注成本更高。

一种自动标注方法是通过 Monte Carlo 采样，将一个推理步骤的质量定义为它通向正确答案的潜力。

设已经生成推理前缀 $s_{\le k}=(s_1,\ldots,s_k)$，利用 Completer 策略 $\pi_{\mathrm{comp}}$ 采样 $N$ 条后续推理路径：

$$
\tau_k^{(1)},\tau_k^{(2)},\ldots,\tau_k^{(N)}
\overset{\mathrm{i.i.d.}}{\sim}
\pi_{\mathrm{comp}}(\cdot\mid x,s_{\le k}).
$$

使用结果验证函数 $g$ 检查每一条完整回答：

$$
z_j=g(x,s_{\le k}\oplus\tau_k^{(j)})\in\{0,1\},
$$

其中 $\oplus$ 表示拼接。常用的潜力有两者估计方式。

**Hard Estimation（HE）**：只要存在一条采样路径能够得到正确答案，就认为该前缀具有求解潜力：

$$
\boxed{c_k^{\mathrm{HE}}=\mathbb I\left[\sum_{j=1}^{N}z_j>0\right]}
$$

**Soft Estimation（SE）**：以采样路径中正确答案所占的比例衡量潜力：
$$
\boxed{c_k^{\mathrm{SE}}=\frac1N\sum_{j=1}^{N}z_j}
$$

### 5.2 Statistical Analysis of HE and SE

令固定 Completer 策略下的真实成功概率为：

$$
p=P_{\pi_{\mathrm{comp}}}(z=1\mid x,s_{\le k}).
$$

假设各次采样条件独立，则 $z_j\sim\operatorname{Bernoulli}(p)$。

对于 SE：

$$
\begin{aligned}
\mathbb E[c_k^{\mathrm{SE}}]&=\frac1N\sum_{j=1}^{N}\mathbb E[z_j]=p,\\
\operatorname{Var}(c_k^{\mathrm{SE}})&=\frac{1}{N^2}\sum_{j=1}^{N}\operatorname{Var}(z_j)
=\frac{p(1-p)}N.
\end{aligned}
$$

因此，SE 是对真实成功概率的无偏估计，增大 $N$ 可以降低估计方差。

对于 HE，由于全部采样均失败的概率为 $(1-p)^N$，令 $q_N=1-(1-p)^N$，则：

$$
\begin{aligned}
\mathbb E[c_k^{\mathrm{HE}}]&=1-(1-p)^N=q_N,\\
\operatorname{Var}(c_k^{\mathrm{HE}})&=q_N(1-q_N).
\end{aligned}
$$

当 $p>0$ 时，$N\to\infty$ 有 $q_N\to1$。例如，若 $p=0.2,\ N=8$，则 HE 获得正标签的概率约为 $0.832$，而 SE 的期望仍为 $0.2$。

因此，增大采样次数可以改善 SE 的估计精度，也可能使 HE 将低潜力前缀标记为正样本。

### 5.3 From the Perspective of RL

将 LLM 的推理过程视为一个 Step-level MDP：

$$
S_k=(x,s_1,\ldots,s_{k-1}),\qquad A_k=s_k,
$$

$$
S_k\xrightarrow{A_k=s_k}S_{k+1}=(x,s_1,\ldots,s_k).
$$

假设中间步骤的即时奖励为 $0$，仅在终止时获得奖励 $z\in\{0,1\}$，且折扣因子 $\gamma=1$。对于非终止状态 $S_{k+1}$，未来累积回报为 $z$，因此：

$$
\begin{aligned}
V^\pi(S_{k+1})
&=\mathbb E_\pi[z\mid S_{k+1}]\\
&=P_\pi(z=1\mid x,s_{\le k}).
\end{aligned}
$$

由统计分析可得：

$$
\boxed{
\begin{aligned}
\mathbb E[c_k^{\mathrm{SE}}\mid S_{k+1}]
&=V^{\pi_{\mathrm{comp}}}(S_{k+1}),\\
\mathbb E[c_k^{\mathrm{HE}}\mid S_{k+1}]
&=1-\big(1-V^{\pi_{\mathrm{comp}}}(S_{k+1})\big)^N.
\end{aligned}
}
$$

因此，从强化学习角度来看，SE 可以视为 MC 策略评估。

## References

1. Bradley, R. A., & Terry, M. E. (1952). [Rank Analysis of Incomplete Block Designs: I. The Method of Paired Comparisons](https://doi.org/10.1093/biomet/39.3-4.324). *Biometrika*.
2. Ouyang, L., et al. (2022). [Training Language Models to Follow Instructions with Human Feedback](https://arxiv.org/abs/2203.02155). *NeurIPS 2022*.
3. Cobbe, K., et al. (2021). [Training Verifiers to Solve Math Word Problems](https://arxiv.org/abs/2110.14168). arXiv.
4. Uesato, J., et al. (2022). [Solving Math Word Problems with Process- and Outcome-Based Feedback](https://arxiv.org/abs/2211.14275). arXiv.
5. Lightman, H., et al. (2023). [Let's Verify Step by Step](https://arxiv.org/abs/2305.20050). *ICLR 2024*.
6. Wang, P., et al. (2024). [Math-Shepherd: Verify and Reinforce LLMs Step-by-step without Human Annotations](https://aclanthology.org/2024.acl-long.510/). *ACL 2024*.
7. Zhang, Z., et al. (2025). [The Lessons of Developing Process Reward Models in Mathematical Reasoning](https://arxiv.org/abs/2501.07301). *Findings of ACL 2025*.
8. Ng, A. Y., Harada, D., & Russell, S. (1999). [Policy Invariance Under Reward Transformations: Theory and Application to Reward Shaping](https://people.eecs.berkeley.edu/~russell/papers/icml99-shaping.pdf). *ICML 1999*.
