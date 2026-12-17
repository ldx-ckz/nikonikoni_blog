---
title: 从零开始的PEFT（二）——QLoRA
image: /assets/post-card/post-card-09-v20260818.jpg
cardImagePosition: center 25%
published: 2026-12-16
description: 从量化基础出发，梳理 NF4、分块量化、双重量化，以及 QLoRA 的前向与反向传播。
tags:
  - Fine-tuning
  - Quantization
  - QLoRA
category: LLM
section: notes
author: nikonikoni
draft: false
---

# 从零开始的PEFT（二）——QLoRA

## 1. 量化基础

### 1.1 数值表示

计算机使用二进制位（bits）表示数值。对于浮点数，其二进制表示由三部分组成：

- **符号位**：决定数值的正负；
- **指数位**：决定数值的数量级；
- **小数位**：决定数值的表示精度。

以 FP16 为例，其 16 个 bits 分别由 1 个符号位、5 个指数位和 10 个小数位组成。

![FP16 的浮点数表示](<images/PEFT from scratch/01-fp16-layout.png>)

衡量数值表示能力的两个重要指标：

- **动态范围**：能够表示的数值范围；
- **精度**：数值表示的细致程度，可通过相邻可表示数值之间的间隔衡量。间隔越小，局部精度越高。

通常，更多的 bits 可以提供更大的动态范围或更高的精度。

![不同数值表示的动态范围与精度](<images/PEFT from scratch/02-numeric-range-and-precision.png>)

### 1.2 量化

**量化**的核心思想是减少表示模型参数所需的 bits 数，在降低存储开销的同时，尽可能保持模型性能。

例如，将模型权重由 FP32 量化至 INT8，每个权重所需的存储空间理论上由 32 bits 降至 8 bits，即原来的 $1/4$。

![FP32 到 INT8 的量化](<images/PEFT from scratch/03-fp32-to-int8.png>)

常见的线性量化方法分为对称量化和非对称量化。

### 1.3 对称量化

对称量化将原始浮点数的值域映射到一个以零为中心的对称区间，且原始空间中的 $0$ 对应量化空间中的 $0$。

一种常见的方法是 **绝对最大值量化**。

![绝对最大值量化](<images/PEFT from scratch/04-absmax-quantization.png>)

设待量化的一组参数为 $\{a_i\}_{i=1}^{n}$，定义其最大绝对值：

$$
\alpha=\max_i |a_i|
$$

若目标量化位数为 $b$，则进行如下映射：

$$
[-\alpha,\alpha]
\longrightarrow
[-(2^{b-1}-1),\ 2^{b-1}-1]
$$

定义缩放因子：

$$
s=\frac{2^{b-1}-1}{\alpha}
$$

量化过程为：

$$
q_i=\operatorname{round}(s a_i)
$$

其中 $\operatorname{round}(\cdot)$ 表示取最近整数，$q_i$ 为量化后的整数。

反量化过程为：

$$
\hat a_i=\frac{q_i}{s}
$$

由于取整过程不可逆，反量化后的数值通常不能完全恢复原始数值，由此产生**量化误差**：

$$
e_i=a_i-\hat a_i
$$

### 1.4 非对称量化

非对称量化直接将原始数据的最小值与最大值映射到目标整数区间的两个端点，不再要求原始区间以零为中心。

一种常见的方法是 **零点量化**。

![非对称量化](<images/PEFT from scratch/05-asymmetric-quantization.png>)

设

$$
\beta=\min_i a_i,\qquad
\alpha=\max_i a_i
$$

对于包含零的原始区间，采用如下映射：

$$
[\beta,\alpha]
\longrightarrow
[-2^{b-1},\ 2^{b-1}-1]
$$

定义缩放因子：

$$
s=\frac{(2^{b-1}-1)-(-2^{b-1})}{\alpha-\beta}
=\frac{2^b-1}{\alpha-\beta}
$$

由于原始区间不一定关于零对称，还需要引入零点$z$，即原始数值 $0$ 在量化空间中对应的整数：

$$
z=\operatorname{round}(-s\beta)-2^{b-1}
$$

量化过程为：

$$
q_i=\operatorname{clip}\left(
\operatorname{round}(s a_i+z),
-2^{b-1},\ 2^{b-1}-1
\right)
$$

反量化过程为：

$$
\hat a_i=\frac{q_i-z}{s}
$$

其中 $\operatorname{clip}$ 将结果限制在目标整数区间内。

### 1.5 离群值与裁剪

离群值是指相较于绝大多数数据明显偏大的或偏小的数值。

在量化过程中，离群值会扩大映射区间，使得大量普通数值被映射到相同或相近的量化值，从而增大量化误差。

一种解决方法是**裁剪**：选取较小的量化区间 $[l,u]$，将区间外的数值映射到边界：

$$
a_i'=\operatorname{clip}(a_i,l,u)
=\min\bigl(\max(a_i,l),u\bigr)
$$

随后对裁剪后的数值进行量化。

![离群值的裁剪](<images/PEFT from scratch/06-outlier-clipping.png>)

裁剪牺牲了离群值的表示精度，却可以提高大部分普通数值的表示精度。

除了按分位数选取裁剪阈值，还可以通过一下两种方法校准：

- 最小化原始数值与反量化数值之间的均方误差（MSE）：

$$
\operatorname{MSE}=\frac{1}{n}\sum_{i=1}^n(a_i-\hat a_i)^2
$$

- 最小化原始数值分布 $P$ 与反量化数值分布 $Q$ 之间的 KL 散度：

$$
D_{\mathrm{KL}}(P\|Q)=\sum_j P_j\log\frac{P_j}{Q_j}
$$

## 2. NormalFloat 4（NF4）

### 2.1 均匀量化的局限性

在前面介绍的线性量化中，量化后的数值在原始空间中是等距分布的。

以 4-bit 对称量化为例，将原始数据除以最大绝对值，将其归一化至 $[-1,1]$，再映射到以下 15 个数值之一：

$$
\mathcal C_{\mathrm{INT4}}
=\left\{\frac{j}{7}\mid j=-7,-6,\ldots,7\right\}
$$

然而，预训练模型的权重通常近似服从以零为中心的正态分布：

$$
W\sim\mathcal N(0,\sigma^2)
$$

![Mistral-7B 的 Query 投影矩阵权重分布](https://lh3.googleusercontent.com/d/1-7WOj0I3JVF1bCTCjV2d3HZbrvxrs64A)

此时，大部分权重集中于零附近，少部分权重分布在两端。若采用均匀量化，一部分量化值会被分配到数据较稀疏的区域，而零附近的量化精度相对不足。

**NF4 的核心思想是根据权重的概率分布分配量化值：在概率密度较高的区域设置更密集的量化值，在概率密度较低的区域设置更稀疏的量化值。**

### 2.2 分位数量化

设随机变量 $X$ 服从连续分布，其累积分布函数（CDF）为：

$$
F_X(x)=P(X\leq x)
$$

定义分位数函数：

$$
Q_X(p)=F_X^{-1}(p),\qquad p\in(0,1)
$$

即 $Q_X(p)$ 表示累积概率为 $p$ 时对应的数值。

对于标准正态分布 $X\sim\mathcal N(0,1)$，记其累积分布函数为 $\Phi$，则：

$$
Q_X(p)=\Phi^{-1}(p)
$$

设量化位数为 $b$，则共有 $K=2^b$ 种编码。通过分位数将原始分布划分为 $K$ 个区间：

$$
t_j=Q_X\left(\frac{j}{K}\right),
\qquad j=1,\ldots,K-1
$$

令 $t_0=-\infty$，$t_K=+\infty$，则每个区间的概率满足：

$$
\begin{aligned}
P(t_{j-1}<X\leq t_j)
&=F_X(t_j)-F_X(t_{j-1})\\
&=\frac{j}{K}-\frac{j-1}{K}\\
&=\frac{1}{K}
\end{aligned}
$$

在每个区间内选择一个代表值，即可构造非均匀的量化码本。

我们也可以从信息论的角度来理解。设量化编码为随机变量 $Y$，每种编码出现的概率为 $p_j$，则其信息熵为：

$$
H(Y)=-\sum_{j=0}^{K-1}p_j\log_2 p_j
\leq\log_2 K=b
$$

当且仅当 $p_j=1/K$ 时取等号。因此，在理想的等概率量化中，所有编码被均衡使用，对于 4-bit 量化，有 $H(Y)=4$ bits。

### 2.3 NF4 的构造

为了保留一个精确的零值，NF4 采用非对称的码本：

- 7 个负值；
- 1 个零值；
- 8 个正值。

取分位数上界 $p_*=0.9677083$，令：

$$
m=\Phi^{-1}(p_*)
$$

分别在正、负两侧划分概率区间：

$$
\begin{aligned}
p_j^+&=\frac12+\frac{j}{8}\left(p_*-\frac12\right),
&&j=1,\ldots,8\\
p_j^-&=\frac12+\frac{j}{7}\left(p_*-\frac12\right),
&&j=1,\ldots,7
\end{aligned}
$$

通过分位数函数得到对应数值，并进行归一化：

$$
\begin{aligned}
c_j^+&=\frac{\Phi^{-1}(p_j^+)}{m},
&&j=1,\ldots,8\\
c_j^-&=-\frac{\Phi^{-1}(p_j^-)}{m},
&&j=1,\ldots,7
\end{aligned}
$$

合并正值、负值与零值，并按升序排列，得到 NF4 的固定码本 $\mathcal C=\{c_0,c_1,\ldots,c_{15}\}$：

| 编码（十进制） | 量化值 | 编码（十进制） | 量化值 |
| :---: | ---: | :---: | ---: |
| 0 | -1.000000 | 8 | 0.079580 |
| 1 | -0.696193 | 9 | 0.160930 |
| 2 | -0.525073 | 10 | 0.246112 |
| 3 | -0.394917 | 11 | 0.337915 |
| 4 | -0.284441 | 12 | 0.440710 |
| 5 | -0.184773 | 13 | 0.562617 |
| 6 | -0.091050 | 14 | 0.722957 |
| 7 | 0.000000 | 15 | 1.000000 |

![均匀量化与 NF4 码本的分布对比](https://lh3.googleusercontent.com/d/1-Ms-lrWOQkFsPG_D9oMcA1UrWzVKSdC7)

### 2.4 分块量化与反量化

若直接对整个权重矩阵进行绝对最大值量化，离群值将影响其他所有权重的量化精度。因此，QLoRA 采用分块量化，将权重矩阵展平后划分为若干个大小为 64 的块，每个块独立计算缩放常数。

设某个块中的权重为 $\{a_i\}_{i=1}^{64}$，定义最大绝对值：

$$
\alpha=\max_i|a_i|
$$

首先，将块内权重归一化至 $[-1,1]$：

$$
x_i=\frac{a_i}{\alpha}
$$

然后，在 NF4 码本中寻找距离 $x_i$ 最近的数值，并存储其索引：

$$
q_i=\arg\min_{j\in\{0,1,\ldots,15\}}|x_i-c_j|
$$

反量化时，根据索引查找码本中的数值，再乘以该块的最大绝对值：

$$
\hat a_i=\alpha c_{q_i}
$$

![分块权重的 NF4 量化与反量化误差](https://lh3.googleusercontent.com/d/1-LE7d2EyKpWFFFzPi43qC-TgA4Skex5f)

### 2.5 存储开销

NF4 对每个权重只存储 4-bit 的索引，但为了反量化，还需要额外存储每一个块的 $\alpha$。

在 QLoRA 中，若每块包含 64 个权重，且 $\alpha$ 以 FP32 存储，则每个权重平均占用：

$$
\frac{64\times4+32}{64}=4.5\text{ bits}
$$

为进一步压缩这些量化常数，QLoRA 引入了双重量化。

## 3. 双重量化

### 3.1 二次量化

设权重被划分为 $M=N/64$ 个分块，第一次 NF4 量化得到的量化常数为：

$$
\boldsymbol\alpha=(\alpha_1,\alpha_2,\ldots,\alpha_M),
\qquad
\alpha_j=\max_{1\leq i\leq64}|a_{j,i}|
$$

其中 $a_{j,i}$ 表示第 $j$ 个分块中的第 $i$ 个权重。

由于量化常数 $\alpha_j$ 均为非负数，QLoRA 首先将其中心化。定义均值：

$$
\mu=\frac1M\sum_{j=1}^M\alpha_j
$$

$$
u_j=\alpha_j-\mu
$$

此时，$\{u_j\}$ 的均值为零，因而可以使用以零为中心的量化方式。

随后，将中心化后的量化常数再次分块，每个块包含 256 个数值。设第 $k$ 个二级分块包含的索引集合为 $G_k$，定义其二级量化常数：

$$
\beta_k=\max_{j\in G_k}|u_j|
$$

再将该分块内的量化常数归一化：

$$
v_j=\frac{u_j}{\beta_k},
\qquad j\in G_k
$$

最后，使用 8-bit 量化方式量化 $v_j$。若其归一化码本为 $\mathcal D=\{d_0,d_1,\ldots,d_{255}\}$，则：

$$
r_j=\arg\min_{l\in\{0,1,\ldots,255\}}
|v_j-d_l|
$$

### 3.2 双重反量化

由于第一级量化常数已经不再以 FP32 的形式存储，反量化时需要依次恢复量化常数和原始权重。

首先，利用二级量化常数 $\beta_k$ 对 8-bit 编码 $r_j$ 反量化，并恢复此前减去的均值：

$$
\hat\alpha_j=\beta_k d_{r_j}+\mu,
\qquad j\in G_k
$$

然后，利用恢复后的 $\hat\alpha_j$ 对第 $j$ 个块中的 NF4 权重进行反量化：

$$
\hat a_{j,i}=\hat\alpha_j c_{q_{j,i}}
$$

合并上述两个步骤：

$$
\boxed{
\hat a_{j,i}=
\left(\beta_k d_{r_j}+\mu\right)c_{q_{j,i}}
}
$$

其中：

- $q_{j,i}$：权重的 NF4 量化索引；
- $r_j$：第一级量化常数的 8-bit 量化索引；
- $\beta_k$：第二级量化常数；
- $\mu$：第一级量化常数的均值。

## 4. QLoRA 的训练机制

LoRA 冻结预训练模型权重 $W_0$，仅训练低秩矩阵 $A$ 和 $B$。QLoRA 在此基础上，将冻结的基座模型权重进一步量化。

QLoRA 采用两种不同的精度：

- **存储精度**：基座模型权重采用 NF4，并对量化常数进行双重量化。
- **计算精度**：在前向传播和反向传播中，将所需的量化权重反量化至 BF16，参与矩阵运算。LoRA 分支同样采用 BF16 进行计算。

### 4.1 前向传播

考虑一个线性层，设：

$$
W_0\in\mathbb R^{d_{\mathrm{out}}\times d_{\mathrm{in}}},
\quad
A\in\mathbb R^{r\times d_{\mathrm{in}}},
\quad
B\in\mathbb R^{d_{\mathrm{out}}\times r}
$$

首先，对量化后的基座模型权重进行双重反量化：

$$
\widehat W_0^{\mathrm{BF16}}
=
\operatorname{doubleDequant}
\left(\beta,r_j,\mu,W_0^{\mathrm{NF4}}\right)
$$

其中 $\beta$ 表示所有第二级量化常数，$r_j$ 表示第一级量化常数的 8-bit 编码，$\mu$ 为第一级量化常数的均值。

设输入 $X\in\mathbb R^{d_{\mathrm{in}}\times T}$，其中 $T$ 表示输入向量的数量，QLoRA 的前向传播可以表示为：

$$
\boxed{
Y=\widehat W_0 X+\frac{\alpha_{\mathrm{LoRA}}}{r}BAX
}
$$

其中：

- $\widehat W_0$：经双重反量化恢复的基座模型权重；
- $r$：LoRA 的秩；
- $\alpha_{\mathrm{LoRA}}$：LoRA 的缩放系数。

### 4.2 反向传播

设损失函数为 $\mathcal L$，来自后续网络的梯度为：

$$
G=\frac{\partial\mathcal L}{\partial Y}
$$

为简化表示，令 $\lambda=\alpha_{\mathrm{LoRA}}/r$。

根据链式法则，可得 LoRA 参数的梯度：

$$
\begin{aligned}
\frac{\partial\mathcal L}{\partial B}
&=\lambda G(AX)^T\\
\frac{\partial\mathcal L}{\partial A}
&=\lambda B^TGX^T
\end{aligned}
$$

虽然 $\widehat W_0$ 对应的基座参数被冻结，但梯度仍需通过该分支传播至前面的网络层：

$$
\boxed{
\frac{\partial\mathcal L}{\partial X}
=
\widehat W_0^TG+\lambda A^TB^TG
}
$$

在反向传播中将 NF4 权重反量化至计算精度，以计算输入的梯度。 因此，QLoRA 无需对量化过程中的取整、码本索引等离散运算求导。

最后，优化器仅更新 $A$ 和 $B$，基座模型的 NF4 编码及量化常数保持不变。


## 参考文献

1. Dettmers, T., Pagnoni, A., Holtzman, A., & Zettlemoyer, L. (2023). [QLoRA: Efficient Finetuning of Quantized LLMs](https://arxiv.org/abs/2305.14314). NeurIPS 2023.
2. Hu, E. J., et al. (2022). [LoRA: Low-Rank Adaptation of Large Language Models](https://arxiv.org/abs/2106.09685). ICLR 2022.
3. Grootendorst, M. (2024). [A Visual Guide to Quantization](https://newsletter.maartengrootendorst.com/p/a-visual-guide-to-quantization). Exploring Language Models.
4. McCormick, C. (2024). [QLoRA and 4-bit Quantization](https://mccormickml.com/2024/09/14/qlora-and-4bit-quantization/).
5. Hugging Face. [Quantization — PEFT Documentation](https://huggingface.co/docs/peft/developer_guides/quantization).
